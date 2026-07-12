import { listModels } from "@/lib/engine/registry";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const models = listModels().map((m) => ({
    id: m.id,
    name: m.name,
    currency: m.currency,
    description: m.description,
    inputCount: m.inputs.length,
    // 附加：版本元数据（单一来源 releases.json；未登记模型为 null）
    activeVersion: m.version ?? null,
    inputSchemaVersion: m.inputSchemaVersion ?? null,
    outputSchemaVersion: m.outputSchemaVersion ?? null,
  }));
  return Response.json({ models });
}
