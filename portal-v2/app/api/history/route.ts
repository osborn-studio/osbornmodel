import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { searchMemory, recentMemory } from "@/lib/memory/store";
import { listAllHistory } from "@/lib/access/policy-service";

// 操作记录（owner 决策 2026-07-12）：admin/root 看全量（policy-service，读必审计，带邮箱归属）；
// 其他账号只看自己（用户作用域 client + RLS memory_self 天然隔离）。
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

  if (user.role === "admin") {
    try {
      const items = await listAllHistory({ userId: user.id, role: user.role }, q);
      return Response.json({ items, scope: "all" });
    } catch {
      // 全量视图失败（如审计写失败 ⇒ 拒绝未审计的读）：降级为本人视图，绝不静默返回未审计的全量数据。
    }
  }

  const items = q ? await searchMemory(user.id, q) : await recentMemory(user.id, 50);
  return Response.json({ items, scope: "self" });
}
