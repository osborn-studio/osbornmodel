import { currentUser, fetchAccessContext } from "@/lib/auth-server";
import { supabaseServer } from "@/lib/supabase/server";
import { resolveEffectiveAccess } from "@/lib/access/authz";
import { redirect } from "next/navigation";

// 页面级：未登录→跳登录；已登录但无权限→返回 upsell 标记，页面据此渲染升级提示。
// 授权走 grant 引擎（与 assertEntitled 同一引擎）；旧 tier 判定已退役。
export async function pageAccess(kind: string, id: string): Promise<{ ok: true } | { ok: false; tier: string }> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const client = await supabaseServer();
  const { grants, memberships } = await fetchAccessContext(client);
  const allowed = resolveEffectiveAccess(
    grants,
    { userId: user.id, role: user.role, status: user.status },
    kind,
    id,
    memberships,
  );
  if (allowed) return { ok: true };
  return { ok: false, tier: user.tier };
}
