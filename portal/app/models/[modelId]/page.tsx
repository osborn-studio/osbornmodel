import Link from "next/link";
import { notFound } from "next/navigation";
import { getModel } from "@/lib/engine/registry";
import type { ModelMeta } from "@/lib/engine/types";
import ModelWorkbench from "@/components/ModelWorkbench";
import LogoutButton from "@/components/LogoutButton";

export const dynamic = "force-dynamic";

export default async function ModelPage({
  params,
}: {
  params: Promise<{ modelId: string }>;
}) {
  const { modelId } = await params;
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
    <main className="max-w-7xl mx-auto px-5 py-6">
      <header className="flex items-center justify-between mb-6">
        <div>
          <Link href="/" className="text-xs" style={{ color: "var(--muted)" }}>
            ← 返回模型列表
          </Link>
          <h1 className="text-lg font-semibold mt-1" style={{ color: "var(--primary)" }}>
            {model.name}
          </h1>
          <p className="text-sm" style={{ color: "var(--muted)" }}>
            {model.description}
          </p>
        </div>
        <LogoutButton />
      </header>
      <ModelWorkbench model={meta} />
    </main>
  );
}
