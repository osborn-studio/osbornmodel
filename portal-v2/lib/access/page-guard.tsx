import { currentUser, fetchAccessContext } from "@/lib/auth-server";
import { supabaseServer } from "@/lib/supabase/server";
import { resolveEffectiveAccess, resolveModelAccess } from "@/lib/access/authz";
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

/**
 * WP-23 复审修复：模型页 Skill-first 授权（skill grant 优先，兼容直接/遗留
 * model grant，含 valuation-model-core 的遗留 model/dcf）。与 compute/runs
 * API 的 assertModelAccess 同一判定核心，仅页面语义不同（upsell 而非 403）。
 */
export async function pageModelAccess(modelId: string): Promise<{ ok: true } | { ok: false; tier: string }> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const client = await supabaseServer();
  const { grants, memberships } = await fetchAccessContext(client);
  const allowed = resolveModelAccess(
    grants,
    { userId: user.id, role: user.role, status: user.status },
    modelId,
    memberships,
  );
  if (allowed) return { ok: true };
  return { ok: false, tier: user.tier };
}
