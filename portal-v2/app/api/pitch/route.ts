import { observeGeneration } from "@/lib/runs/generation-observation";
import { NextRequest } from "next/server";
import { assertEntitled, accessErrorResponse } from "@/lib/auth-server";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest | Request) {
  try {
    await assertEntitled("model", "pitch");
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const body = await request.text();
  return observeGeneration("deck.project-pitch", () => proxyBackend("/pitch", { method: "POST", body, timeoutMs: 240_000 }));
}
