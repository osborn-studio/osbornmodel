import { getModel } from "@/lib/engine/registry";
import { assertModelAccess, accessErrorResponse } from "@/lib/auth-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/**
 * 模型元数据与 page/compute/runs 同一 Skill-first 授权（WP-27 复审修复：
 * 元数据 IDOR）。assertModelAccess 未登录 → 401、无 grant → 403，均不携带
 * 任何私有 defaults/description/output spec 字节。
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ modelId: string }> },
) {
  const { modelId } = await params;
  try {
    await assertModelAccess(modelId);
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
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
