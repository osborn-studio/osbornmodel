import { listModels } from "@/lib/engine/registry";
import { isAuthenticated } from "@/lib/auth-server";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAuthenticated())) {
    return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  }
  const models = listModels().map((m) => ({
    id: m.id,
    name: m.name,
    currency: m.currency,
    description: m.description,
    inputCount: m.inputs.length,
  }));
  return Response.json({ models });
}
