import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { backendActorHeaders, proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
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
  return proxyBackend("/review-analyzer", {
    method: "POST",
    body,
    headers: backendActorHeaders(user),
  });
}
