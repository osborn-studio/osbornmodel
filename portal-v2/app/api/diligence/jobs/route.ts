import { NextRequest } from "next/server";
import { isAuthenticated } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  return proxyBackend("/jobs");
}

export async function POST(request: NextRequest) {
  if (!(await isAuthenticated())) return Response.json({ error: "未授权，请先登录" }, { status: 401 });
  const body = await request.text();
  return proxyBackend("/jobs", { method: "POST", body });
}
