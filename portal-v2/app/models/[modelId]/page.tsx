import { notFound } from "next/navigation";
import { getModel } from "@/lib/engine/registry";
import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import type { ModelMeta } from "@/lib/engine/types";
import type { ComputeResult } from "@/lib/engine/types";
import { initialValues } from "@/lib/models/workbench/logic";
import { ModelShell } from "@/components/shell/ModelShell";
import ModelWorkbench from "@/components/models/workbench/ModelWorkbench";

export const dynamic = "force-dynamic";

export default async function ModelPage({
  params,
}: {
  params: Promise<{ modelId: string }>;
}) {
  const { modelId } = await params;
  // 页面级权限校验：未登录跳登录；登录但无权限渲染 upsell。
  const access = await pageAccess("model", modelId);
  if (!access.ok) return <Upsell tier={access.tier} />;
  const model = getModel(modelId);
  if (!model) notFound();

  // 服务端以发布默认向量预算初始结果（纯 compute，不创建 durable run；
  // 客户端挂载零 fetch —— WP-23 第三轮修复的稳定初始化）。
  let initialResult: ComputeResult | null = null;
  try {
    initialResult = model.compute(initialValues(model.inputs));
  } catch {
    initialResult = null;
  }

  // 仅传递元数据到客户端：compute 函数留在服务端（黑匣子）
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
    <ModelShell title={model.name} currency={model.currency} version={model.version}>
      {/* key 绑定 model.id：切换模型时整体重挂载，避免沿用旧模型的输入/结果状态（Codex 审阅 · 中） */}
      <ModelWorkbench
        key={meta.id}
        model={meta}
        initialResult={initialResult}
        durableRunsEnabled={process.env.RUN_PERSISTENCE_ENABLED === "true"}
      />
    </ModelShell>
  );
}
