import { notFound } from "next/navigation";
import { getModel } from "@/lib/engine/registry";
import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import type { ModelMeta } from "@/lib/engine/types";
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
        durableRunsEnabled={process.env.RUN_PERSISTENCE_ENABLED === "true"}
      />
    </ModelShell>
  );
}
