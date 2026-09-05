import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { backendActorHeaders, proxyBackend } from "@/lib/backend-proxy";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest | Request) {
  let user;
  try {
    user = await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const taskType = new URL(request.url).searchParams.get("taskType");
  return proxyBackend(`/jobs${taskType ? `?taskType=${encodeURIComponent(taskType)}` : ""}`, {
    headers: backendActorHeaders(user),
  });
}

export async function POST(request: NextRequest | Request) {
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
