import { tradingCompsEnabled } from "@/lib/playground/finance-flags";
import { currentUser, fetchAccessContext } from "@/lib/auth-server";
import { supabaseServer } from "@/lib/supabase/server";
import { resolveEffectiveAccess, resolveModelAccess } from "@/lib/access/authz";
import { redirect } from "next/navigation";
import {
  BLTH_DCF_SKILL_ID,
  BUFFETT_SYSTEM_FLOW_SKILL_ID,
  CXMT_DOUBLE_BAND_SKILL_ID,
  VALUATION_MODEL_CORE_SKILL_ID,
} from "@/lib/playground/registry";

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

/**
 * WP-30/31/33：统一估值 landing 的窄页面守卫。不硬编码套餐 —— 逐卡片用既有
 * grant 引擎计算可用性（model 卡片沿用 Skill-first 模型授权含遗留 model/dcf
 * grant；Buffett 卡片用 skill grant），一个卡片的 grant 绝不解锁另一张卡片；
 * 持有任意一个原子 Skill/模型 grant 即可进入 landing，否则渲染 Upsell。
 */
export async function pageValuationLandingAccess(): Promise<{
  ok: boolean;
  tier: string;
  cards: Record<string, boolean>;
}> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const client = await supabaseServer();
  const { grants, memberships } = await fetchAccessContext(client);
  const subject = { userId: user.id, role: user.role, status: user.status };

  // 逐卡片独立判定：model 卡片走 resolveModelAccess（Skill grant + 直接/遗留
  // model grant）；Buffett 卡片只认 skill/investment.buffett-system-flow grant。
  const cards: Record<string, boolean> = {
    ...(tradingCompsEnabled() ? { "equity.trading-comps": resolveEffectiveAccess(grants, subject, "skill", "equity.trading-comps", memberships) } : {}),
    [VALUATION_MODEL_CORE_SKILL_ID]: resolveModelAccess(grants, subject, "valuation-model-core", memberships),
    [CXMT_DOUBLE_BAND_SKILL_ID]: resolveModelAccess(grants, subject, "cxmt-double-band", memberships),
    [BLTH_DCF_SKILL_ID]: resolveModelAccess(grants, subject, "blth-dcf", memberships),
    [BUFFETT_SYSTEM_FLOW_SKILL_ID]: resolveEffectiveAccess(
      grants, subject, "skill", BUFFETT_SYSTEM_FLOW_SKILL_ID, memberships,
    ),
  };
  return { ok: Object.values(cards).some(Boolean), tier: user.tier, cards };
}
