import { NextRequest } from "next/server";
import { getModel } from "@/lib/engine/registry";
import { validateInputs } from "@/lib/engine/validate";
import { isAuthenticated } from "@/lib/auth-server";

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
  // 黑匣子防线：必须是有效登录会话才能调用计算（HMAC 校验，运行时读 AUTH_SECRET）。
  if (!(await isAuthenticated())) {
    return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  }
  const { modelId } = await params;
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
    return Response.json({ result });
  } catch (e) {
    return Response.json(
      { error: "计算失败", message: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
