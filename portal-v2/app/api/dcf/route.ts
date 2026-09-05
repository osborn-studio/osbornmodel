import { observeGeneration } from "@/lib/runs/generation-observation";
import { NextRequest } from "next/server";
import { assertEntitled, accessErrorResponse, type AccessUser } from "@/lib/auth-server";
import { backendActorHeaders, proxyBackend } from "@/lib/backend-proxy";
import { buildMemoryItem } from "@/lib/memory/build";
import { saveMemory } from "@/lib/memory/store";
import { afterResponse } from "@/lib/after-response";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest | Request) {
  let user: AccessUser;
  try {
    user = await assertEntitled("model", "dcf");
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const body = await request.text();
  const res = await observeGeneration("equity.generic-dcf", () => proxyBackend("/dcf", { method: "POST", body, headers: backendActorHeaders(user), timeoutMs: 240_000 }));
  if (res.ok) {
    // 命中成功才写记忆；不阻塞响应（fire-and-forget），saveMemory 内部已吞掉异常，永不影响用户结果。
    let company = "";
    try {
      company = String(JSON.parse(body)?.company ?? "");
    } catch { /* 请求体非 JSON 或无 company 字段，忽略 */ }
    afterResponse(() => saveMemory(user.id, buildMemoryItem("model_run", { model: "dcf", company, summary: "DCF 估值", ref: undefined })));
  }
  return res;
}
