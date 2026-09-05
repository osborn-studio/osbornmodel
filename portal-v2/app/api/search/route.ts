import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { consumeSearch } from "@/lib/access/consume";
import { proxyBackend } from "@/lib/backend-proxy";
import { buildMemoryItem } from "@/lib/memory/build";
import { saveMemory } from "@/lib/memory/store";
import { afterResponse } from "@/lib/after-response";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest | Request) {
  let user;
  try {
    user = await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const quota = await consumeSearch(user);
  if (!quota.ok) return Response.json({ error: "今日搜索次数已用完，升级套餐可提升额度" }, { status: 429 });
  const body = await request.text();
  const res = await proxyBackend("/search", { method: "POST", body, timeoutMs: 90_000 });
  if (res.ok) {
    // 记忆写入不阻塞响应：fire-and-forget，saveMemory 内部已吞掉异常，永不影响用户结果。
    let query = "";
    try {
      query = String(JSON.parse(body)?.query ?? "");
    } catch { /* 请求体非 JSON 或无 query 字段，忽略 */ }
    afterResponse(() => saveMemory(user.id, buildMemoryItem("search", { query, ref: undefined })));
  }
  return res;
}
