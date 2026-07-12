import { getModel } from "@/lib/engine/registry";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ modelId: string }> },
) {
  try {
    await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const { modelId } = await params;
  const model = getModel(modelId);
  if (!model) return Response.json({ error: "模型不存在" }, { status: 404 });
  // 不下发 compute 函数：黑匣子只在服务端执行
  return Response.json({
    id: model.id,
    name: model.name,
    currency: model.currency,
    description: model.description,
    inputs: model.inputs,
    outputs: model.outputs,
    // 附加：版本元数据（单一来源 releases.json；未登记模型为 null）
    activeVersion: model.version ?? null,
    inputSchemaVersion: model.inputSchemaVersion ?? null,
    outputSchemaVersion: model.outputSchemaVersion ?? null,
  });
}
