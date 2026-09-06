import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { backendActorHeaders, proxyBackend } from "@/lib/backend-proxy";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET() {
  let user;
  try {
    user = await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  return proxyBackend("/jobs", { headers: backendActorHeaders(user) });
}

export async function POST(request: NextRequest) {
  let user;
  try {
    user = await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const body = await request.text();
  return proxyBackend("/jobs", { method: "POST", body, headers: backendActorHeaders(user) });
}
