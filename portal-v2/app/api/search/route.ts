import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { consumeSearch } from "@/lib/access/consume";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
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
  return proxyBackend("/search", { method: "POST", body });
}
