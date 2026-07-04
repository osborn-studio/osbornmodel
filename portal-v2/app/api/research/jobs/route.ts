import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest | Request) {
  try {
    await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const taskType = new URL(request.url).searchParams.get("taskType");
  return proxyBackend(`/jobs${taskType ? `?taskType=${encodeURIComponent(taskType)}` : ""}`);
}

export async function POST(request: NextRequest | Request) {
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
