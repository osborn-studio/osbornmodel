import { NextRequest } from "next/server";
import { isAuthenticated } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/**
 * 确定性重算代理。前端在用户编辑假设后调用：
 * POST /api/dcf/recompute { company, assumptions:<flat DcfAssumptions> }
 * → 后端 /dcf/recompute（无 LLM，快速）→ 同 DcfResponse 结构。
 * 与 /api/dcf 一致：edge 运行、登录守卫、原样透传 body 至后端。
 */
export async function POST(request: NextRequest | Request) {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  const body = await request.text();
  return proxyBackend("/dcf/recompute", { method: "POST", body });
}
