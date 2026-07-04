import { currentUser } from "@/lib/auth-server";
import { supabaseServer } from "@/lib/supabase/server";
import { isEntitled, type EntitlementRow } from "@/lib/access/entitlements";
import { redirect } from "next/navigation";

// 页面级：未登录→跳登录；已登录但无权限→返回 upsell 标记，页面据此渲染升级提示。
export async function pageAccess(kind: string, id: string): Promise<{ ok: true } | { ok: false; tier: string }> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const client = await supabaseServer();
  const { data } = await client.from("entitlements").select("tier,resource_kind,resource_id");
  if (isEntitled((data ?? []) as EntitlementRow[], user.tier, kind, id)) return { ok: true };
  return { ok: false, tier: user.tier };
}
