import { observeGeneration } from "@/lib/runs/generation-observation";
import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { backendActorHeaders, proxyBackend } from "@/lib/backend-proxy";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest | Request) {
  let user;
  try {
    user = await requireUser();
  } catch (error) {
    const response = accessErrorResponse(error);
    if (response) return response;
    throw error;
  }
  const body = await request.text();
  return observeGeneration("ecommerce.review-analyzer", () => proxyBackend("/review-analyzer", {
    method: "POST",
    body,
    headers: backendActorHeaders(user),
    timeoutMs: 240_000,
  }));
}
