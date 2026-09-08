import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AccessGrant } from "@/lib/access/authz";

const auth = vi.hoisted(() => ({ currentUser: vi.fn(), fetchAccessContext: vi.fn() }));
vi.mock("@/lib/auth-server", () => auth);
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({}) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
vi.mock("@/components/shell/ModelShell", () => ({ ModelShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
import Page from "@/app/playground/[skillId]/page";
import { pageValuationLandingAccess } from "@/lib/access/page-guard";

const skill = (id: string, effect: "allow" | "deny" = "allow"): AccessGrant => ({ resourceKind: "skill", resourceId: id, effect });
const grants = (items: AccessGrant[]) => auth.fetchAccessContext.mockResolvedValue({ grants: items, memberships: [] });
const render = async () => renderToStaticMarkup(await Page({ params: Promise.resolve({skillId:"equity.trading-comps"}), searchParams: Promise.resolve({}) }));
beforeEach(() => {
  for (const flag of ["FINANCE_TRADING_COMPS_ENABLED", "RUN_PERSISTENCE_ENABLED", "RUN_HISTORY_ENABLED", "RUN_REPLAY_ENABLED", "FINANCE_TRIAL_EVENTS_ENABLED"]) vi.stubEnv(flag, "true");
  auth.currentUser.mockResolvedValue({ id: "member-a", role: "member", status: "active", tier: "free" });
  grants([]);
});
afterEach(() => vi.unstubAllEnvs());

describe("F1 actual landing and grant resolver parity", () => {
  it("a comps-only grant opens its panel and leaves legacy cards locked", async () => {
    grants([skill("equity.trading-comps")]);
    const access = await pageValuationLandingAccess();
    expect(access.ok).toBe(true);
    expect(Object.entries(access.cards).filter(([, allowed]) => allowed).map(([id]) => id)).toEqual(["equity.trading-comps"]);
    expect(await render()).toContain("运行固定样例");
  });
  it("legacy grant allows landing but never the comps panel; deny wins", async () => {
    grants([skill("equity.valuation-model-core")]);
    expect(await render()).not.toContain("运行固定样例");
    grants([skill("equity.trading-comps"), skill("equity.trading-comps", "deny")]);
    expect((await pageValuationLandingAccess()).ok).toBe(false);
    expect(await render()).not.toContain("运行固定样例");
  });
  it("flag off closes a comps-only landing; unauthenticated users redirect", async () => {
    grants([skill("equity.trading-comps")]);
    vi.stubEnv("FINANCE_TRADING_COMPS_ENABLED", "false");
    expect((await pageValuationLandingAccess()).ok).toBe(false);
    expect(await render()).not.toContain("运行固定样例");
    auth.currentUser.mockResolvedValue(null);
    await expect(render()).rejects.toThrow("redirect:/login");
  });
});
