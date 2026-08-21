/**
 * WP-30/31/33：统一估值 landing 窄页面守卫验收测试（真实 grant 引擎 +
 * 假 Supabase 会话）。覆盖：混合 grant 注入、逐卡片授权互不串联、遗留
 * model/dcf grant 兼容、deny 优先、无任何 grant → Upsell（ok=false）、
 * 未登录 → redirect /login（不硬编码套餐）。
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ supabaseServer: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((to: string) => {
  throw new Error(`REDIRECT:${to}`);
}) }));

import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { pageValuationLandingAccess } from "@/lib/access/page-guard";
import type { AccessGrant } from "@/lib/access/authz";

// fetchAccessContext 直接 await select(cols) 返回的数据集；这里给出通用的假客户端。
function fakeClientWithContext(grants: AccessGrant[]) {
  const rows = (table: string) =>
    table === "access_grants"
      ? grants.map((g) => ({
          subject_user_id: g.subjectUserId ?? null,
          resource_kind: g.resourceKind,
          resource_id: g.resourceId,
          effect: g.effect,
          expiry: g.expiry ?? null,
        }))
      : [];
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from(table: string) {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { tier: "free", role: "owner", status: "active" }, error: null }),
            }),
          }),
        };
      }
      return {
        select: async () => ({ data: rows(table), error: null }),
      };
    },
  } as any;
}

vi.mocked(supabaseServer).mockImplementation(async () => fakeClientWithContext([]) as never);

function withGrants(grants: AccessGrant[]) {
  vi.mocked(supabaseServer).mockImplementation(async () => fakeClientWithContext(grants) as never);
}

const SKILL = (id: string): AccessGrant => ({ resourceKind: "skill", resourceId: id, effect: "allow" });
const MODEL = (id: string): AccessGrant => ({ resourceKind: "model", resourceId: id, effect: "allow" });

const CARDS = [
  "investment.buffett-system-flow",
  "equity.valuation-model-core",
  "equity.cxmt-double-band",
  "equity.blth-dcf",
];

describe("pageValuationLandingAccess", () => {
  it("未登录 → redirect /login（而非 Upsell）", async () => {
    vi.mocked(supabaseServer).mockImplementation(async () => ({
      auth: { getUser: async () => ({ data: { user: null }, error: null }) },
      from: () => { throw new Error("unreachable"); },
    }) as never);
    await expect(pageValuationLandingAccess()).rejects.toThrow("REDIRECT:/login");
    expect(redirect).toHaveBeenCalledWith("/login");
  });

  it("无任何四个原子 grant → ok:false（Upsell），四卡片全锁", async () => {
    withGrants([SKILL("unrelated.skill")]);
    const access = await pageValuationLandingAccess();
    expect(access.ok).toBe(false);
    expect(Object.values(access.cards).every((v) => v === false)).toBe(true);
  });

  it("持有任意单一 grant 即进入 landing，且只解锁对应卡片（混合 grant 注入）", async () => {
    withGrants([SKILL("equity.cxmt-double-band")]);
    const access = await pageValuationLandingAccess();
    expect(access.ok).toBe(true);
    expect(access.cards["equity.cxmt-double-band"]).toBe(true);
    expect(access.cards["equity.valuation-model-core"]).toBe(false);
    expect(access.cards["equity.blth-dcf"]).toBe(false);
    expect(access.cards["investment.buffett-system-flow"]).toBe(false);
  });

  it("Buffett skill grant 只解锁 Buffett 卡片，不解锁数值模型卡片", async () => {
    withGrants([SKILL("investment.buffett-system-flow")]);
    const access = await pageValuationLandingAccess();
    expect(access.ok).toBe(true);
    expect(access.cards["investment.buffett-system-flow"]).toBe(true);
    for (const id of CARDS.filter((c) => c !== "investment.buffett-system-flow")) {
      expect(access.cards[id]).toBe(false);
    }
  });

  it("遗留 model/dcf grant 解锁估值核心卡片（文档化遗留兼容）", async () => {
    withGrants([MODEL("dcf")]);
    const access = await pageValuationLandingAccess();
    expect(access.ok).toBe(true);
    expect(access.cards["equity.valuation-model-core"]).toBe(true);
    expect(access.cards["equity.cxmt-double-band"]).toBe(false);
  });

  it("直接 model grant 逐模型生效；deny 优先于 allow", async () => {
    withGrants([MODEL("blth-dcf")]);
    expect((await pageValuationLandingAccess()).cards["equity.blth-dcf"]).toBe(true);

    withGrants([MODEL("blth-dcf"), { resourceKind: "model", resourceId: "blth-dcf", effect: "deny" }]);
    const access = await pageValuationLandingAccess();
    expect(access.cards["equity.blth-dcf"]).toBe(false);
    expect(access.ok).toBe(false);
  });

  it("BLTH skill allow 只解锁 BLTH 卡片（复审修复：修复前该 grant 曾无法解锁）", async () => {
    withGrants([SKILL("equity.blth-dcf")]);
    const access = await pageValuationLandingAccess();
    expect(access.ok).toBe(true);
    expect(access.cards["equity.blth-dcf"]).toBe(true);
    for (const id of CARDS.filter((c) => c !== "equity.blth-dcf")) {
      expect(access.cards[id]).toBe(false);
    }
  });

  it("BLTH skill deny 覆盖直接 model allow（deny 优先）", async () => {
    withGrants([MODEL("blth-dcf"), { resourceKind: "skill", resourceId: "equity.blth-dcf", effect: "deny" }]);
    const access = await pageValuationLandingAccess();
    expect(access.cards["equity.blth-dcf"]).toBe(false);
    expect(access.ok).toBe(false);
  });

  it("四个原子 Skill allow grant 各自独立解锁、仅解锁自己的卡片", async () => {
    for (const skillId of CARDS) {
      withGrants([SKILL(skillId)]);
      const access = await pageValuationLandingAccess();
      expect(access.ok).toBe(true);
      for (const other of CARDS) {
        expect(access.cards[other]).toBe(other === skillId);
      }
    }
  });

  it("混合多 grant：各卡片独立命中，互不串联", async () => {
    withGrants([
      SKILL("investment.buffett-system-flow"),
      SKILL("equity.cxmt-double-band"),
      MODEL("blth-dcf"),
    ]);
    const access = await pageValuationLandingAccess();
    expect(access.ok).toBe(true);
    expect(access.cards).toEqual({
      "investment.buffett-system-flow": true,
      "equity.valuation-model-core": false,
      "equity.cxmt-double-band": true,
      "equity.blth-dcf": true,
    });
  });
});

