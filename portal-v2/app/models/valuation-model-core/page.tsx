import { notFound } from "next/navigation";
import { getModel } from "@/lib/engine/registry";
import { pageModelAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";
import { initialValues } from "@/lib/models/workbench/logic";
import { ModelShell } from "@/components/shell/ModelShell";
import CoreWorkbench from "@/components/models/valuation-model-core/CoreWorkbench";
import { VALUATION_MODEL_CORE_SKILL_ID, getPlayground } from "@/lib/playground/registry";

export const dynamic = "force-dynamic";

/**
 * WP-23：valuation-model-core 专属工作台页面（静态段优先于 /models/[modelId]，
 * 公共 URL = /models/valuation-model-core）。权限、模型解析与 compute 黑匣子
 * 约束与通用页面完全一致；差异仅在接入共享 PlaygroundShell 与审计报告视图
 * （服务端注入版本元组，engine/registry 不进浏览器 bundle）。
 */
export default async function ValuationModelCorePage() {
  // 页面级权限校验（WP-23 复审修复：Skill-first，兼容遗留 model/dcf）：
  // 未登录跳登录；登录但无权限渲染 upsell。
  const access = await pageModelAccess("valuation-model-core");
  if (!access.ok) return <Upsell tier={access.tier} />;
  const model = getModel("valuation-model-core");
  if (!model) notFound();

  const playground = getPlayground(VALUATION_MODEL_CORE_SKILL_ID);
  if (!playground || playground.kind !== "model") notFound();

  // 服务端以发布默认向量预算初始结果（纯 compute，不创建 durable run；
  // 客户端挂载零 fetch —— WP-23 第三轮修复的稳定初始化）。
  let initialResult: ComputeResult | null = null;
  try {
    initialResult = model.compute(initialValues(model.inputs));
  } catch {
    initialResult = null;
  }

  // 仅传递元数据到客户端：compute 函数与 engine registry 留在服务端（黑匣子）。
  const meta: ModelMeta = {
    id: model.id,
    name: model.name,
    currency: model.currency,
    description: model.description,
    inputs: model.inputs,
    outputs: model.outputs,
    version: model.version,
    inputSchemaVersion: model.inputSchemaVersion,
    outputSchemaVersion: model.outputSchemaVersion,
  };

  return (
    <ModelShell hideTitle title={model.name} currency={model.currency} version={model.version}>
      <CoreWorkbench
        key={meta.id}
        model={meta}
        version={playground.version}
        skillId={playground.skillId}
        initialResult={initialResult}
        durableRunsEnabled={process.env.RUN_PERSISTENCE_ENABLED === "true"}
      />
    </ModelShell>
  );
}
