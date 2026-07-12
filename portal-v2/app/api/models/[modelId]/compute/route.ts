import { NextRequest } from "next/server";
import { getModel } from "@/lib/engine/registry";
import { validateInputs } from "@/lib/engine/validate";
import { assertEntitled, accessErrorResponse } from "@/lib/auth-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/**
 * 黑匣子入口：输入发往服务端，公式仅在此执行，结果回传。
 * 浏览器永远拿不到 compute 源码。
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ modelId: string }> },
) {
  const { modelId } = await params;
  // 黑匣子防线：必须是有效登录会话且对该模型有权限才能调用计算。
  try {
    await assertEntitled("model", modelId);
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const model = getModel(modelId);
  if (!model) return Response.json({ error: "模型不存在" }, { status: 404 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return Response.json({ error: "请求体无效" }, { status: 400 });
  }
  const inputs = (body as Record<string, unknown>).inputs ?? body;

  const v = validateInputs(model, inputs);
  if (!v.ok) {
    return Response.json({ error: "输入校验失败", details: v.errors }, { status: 422 });
  }

  try {
    const result = model.compute(v.data);
    // 附加：modelVersion（不改动 result 字节——AC-04 快照证明）
    return Response.json({ result, modelVersion: model.version ?? null });
  } catch (e) {
    return Response.json(
      { error: "计算失败", message: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
