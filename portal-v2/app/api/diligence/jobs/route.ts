import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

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
  return proxyBackend("/jobs");
}

export async function POST(request: NextRequest) {
  try {
    await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const body = await request.text();
  return proxyBackend("/jobs", { method: "POST", body });
}
