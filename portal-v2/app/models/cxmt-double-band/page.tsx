import { notFound } from "next/navigation";
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";
import { pageModelAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";
import { initialValues } from "@/lib/models/workbench/logic";
import { ModelShell } from "@/components/shell/ModelShell";
import CxmtWorkbench from "@/components/models/cxmt/CxmtWorkbench";
import { CXMT_DOUBLE_BAND_SKILL_ID, getPlayground } from "@/lib/playground/registry";
import { CXMT_ENGINE_VERSION } from "@/lib/engine/models/cxmt-double-band/definition";

export const dynamic = "force-dynamic";

/**
 * WP-27：cxmt-double-band 专属工作台页面（静态段优先于 /models/[modelId]）。
 * 私有模型授权走 pageModelAccess（skill-first，MODEL_AUTHZ 默认拒绝）。
 *
 * 预发布集成（WP-27）：releases.json 尚未登记 cxmt 发布行，model.version
 * 与 playground 版本元组的引擎/schema 位缺席。此处显式处理缺席——展示层
 * 引擎版本回落引擎常量 CXMT_ENGINE_VERSION（仅显示，不伪造发布元数据）；
 * 需要注册发布行的 durable 端点留待下一个 release 任务。
 */
export default async function CxmtDoubleBandPage() {
  const access = await pageModelAccess("cxmt-double-band");
  if (!access.ok) return <Upsell tier={access.tier} />;
  const model = getModel("cxmt-double-band");
  if (!model) notFound();

  const playground = getPlayground(CXMT_DOUBLE_BAND_SKILL_ID);
  if (!playground || playground.kind !== "model") notFound();

  // 服务端以 canonical 默认向量预算初始结果（纯 compute，不创建 durable run；
  // 客户端挂载零 fetch）。适配器从冻结默认值取 deep copy，黄金锚点可复现。
  let initialResult: ComputeResult | null = null;
  try {
    initialResult = model.compute(initialValues(model.inputs));
  } catch {
    initialResult = null;
  }

  // 版本元数据缺席显式处理：发布行存在 → registry 单一来源；缺席 → 引擎常量
  // 仅用于显示（不写 releases.json，不伪造 releaseDigest）。
  const release = getActiveRelease("cxmt-double-band");
  const version = release
    ? playground.version
    : { ...playground.version, engineVersion: CXMT_ENGINE_VERSION };

  // 预发布 durable 门控（WP-27 复审修复）：releases.json 登记活动发布行之前，
  // 即使 RUN_PERSISTENCE_ENABLED=true 也强制 durableRunsEnabled=false——
  // durable 端点会因 MODEL_VERSION_UNAVAILABLE 拒绝，用户 Run 必须走非 durable
  // compute 端点且恰好一次。下一个 release 任务登记发布行后，本表达式无需
  // 修改即自动启用 durable（release 存在 && flag 开）。
  const durableRunsEnabled = release !== undefined && process.env.RUN_PERSISTENCE_ENABLED === "true";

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
    <ModelShell hideTitle title={model.name} currency={model.currency} version={model.version ?? CXMT_ENGINE_VERSION}>
      <CxmtWorkbench
        key={meta.id}
        model={meta}
        version={version}
        skillId={playground.skillId}
        initialResult={initialResult}
        durableRunsEnabled={durableRunsEnabled}
      />
    </ModelShell>
  );
}
