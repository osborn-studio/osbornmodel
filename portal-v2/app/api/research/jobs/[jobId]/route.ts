import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { backendActorHeaders, proxyBackend } from "@/lib/backend-proxy";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  let user;
  try {
    user = await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const { jobId } = await params;
  return proxyBackend(`/jobs/${encodeURIComponent(jobId)}`, { headers: backendActorHeaders(user) });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  let user;
  try {
    user = await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const { jobId } = await params;
  return proxyBackend(`/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: "POST", headers: backendActorHeaders(user),
  });
}
