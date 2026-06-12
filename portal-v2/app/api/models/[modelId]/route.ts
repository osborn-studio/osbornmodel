import { getModel } from "@/lib/engine/registry";
import { isAuthenticated } from "@/lib/auth-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ modelId: string }> },
) {
  if (!(await isAuthenticated())) {
    return Response.json({ error: "未授权，请先登录" }, { status: 401 });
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
  });
}
