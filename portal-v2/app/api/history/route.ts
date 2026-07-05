import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { searchMemory, recentMemory } from "@/lib/memory/store";

// 我的历史：有 q 走 FTS 检索，无 q 走最近记录（RLS 自动只见本人）。
export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  let user;
  try {
    user = await requireUser();
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const items = q ? await searchMemory(user.id, q) : await recentMemory(user.id, 50);
  return Response.json({ items });
}
