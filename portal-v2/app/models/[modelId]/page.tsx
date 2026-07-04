import Link from "next/link";
import { notFound } from "next/navigation";
import { getModel } from "@/lib/engine/registry";
import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import type { ModelMeta } from "@/lib/engine/types";
import ModelWorkbench from "@/components/ModelWorkbench";
import LogoutButton from "@/components/LogoutButton";
import { BrandMark } from "@/components/icons";

export const dynamic = "force-dynamic";

export default async function ModelPage({
  params,
}: {
  params: Promise<{ modelId: string }>;
}) {
  const { modelId } = await params;
  // 页面级权限校验：未登录跳登录；登录但无权限渲染 upsell。
  const access = await pageAccess("model", modelId);
  if (!access.ok) return <Upsell need="model" tier={access.tier} />;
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
  };

  return (
    <>
      <header className="sticky top-0 z-30" style={{ background: "rgba(244,246,251,.85)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--border)" }}>
        <div className="mx-auto flex items-center gap-4" style={{ maxWidth: 1320, padding: "11px 24px" }}>
          <Link href="/" aria-label="首页"><BrandMark size={28} /></Link>
          <span className="flex items-center gap-2" style={{ color: "var(--soft)", fontSize: 13 }}>
            <Link href="/">模型</Link> ›
          </span>
          <div className="flex items-center gap-2.5 bg-white rounded-[10px] font-semibold" style={{ border: "1px solid var(--border)", padding: "7px 12px", fontSize: 13 }}>
            {model.name}
            <span className="num" style={{ fontSize: 10.5, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 6, padding: "1px 6px" }}>{model.currency}</span>
          </div>
          <span className="flex-1" />
          <span className="hidden sm:flex items-center gap-2 rounded-full bg-white" style={{ border: "1px solid var(--border)", padding: "5px 11px", fontSize: 12, color: "var(--muted)" }}>
            <span className="inline-block rounded-full" style={{ width: 6, height: 6, background: "var(--positive)", boxShadow: "0 0 0 3px rgba(31,122,77,.16)" }} /> 服务端计算
          </span>
          <LogoutButton />
        </div>
      </header>
      <main className="mx-auto" style={{ maxWidth: 1320, padding: "20px 24px 56px" }}>
        {/* key 绑定 model.id：切换模型时整体重挂载，避免沿用旧模型的输入/结果状态（Codex 审阅 · 中） */}
        <ModelWorkbench key={meta.id} model={meta} />
      </main>
    </>
  );
}
