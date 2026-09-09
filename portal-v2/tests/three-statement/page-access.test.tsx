import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const auth = vi.hoisted(() => ({ currentUser: vi.fn(), fetchAccessContext: vi.fn(), isAuthenticated: vi.fn() }));
vi.mock("@/lib/auth-server", () => auth);
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({}) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
import Page from "@/app/playground/[skillId]/page";
const render = async (skillId="finance.three-statement-forecast") => renderToStaticMarkup(await Page({params:Promise.resolve({skillId}),searchParams:Promise.resolve({})}));
beforeEach(() => {
  for (const flag of ["FINANCE_THREE_STATEMENT_ENABLED", "RUN_PERSISTENCE_ENABLED", "RUN_HISTORY_ENABLED", "RUN_REPLAY_ENABLED", "FINANCE_TRIAL_EVENTS_ENABLED"]) vi.stubEnv(flag, "true");
  auth.currentUser.mockResolvedValue({ id: "member-a", role: "member", status: "active", tier: "free" });
  auth.isAuthenticated.mockResolvedValue(true);
  auth.fetchAccessContext.mockResolvedValue({ grants: [], memberships: [] });
});
afterEach(() => vi.unstubAllEnvs());
it("actual finance page uses skill grants, explicit deny and the same feature flag", async () => {
  expect(await render()).not.toContain("运行固定样例");
  const grant = { resourceKind: "skill", resourceId: "finance.three-statement-forecast", effect: "allow" };
  auth.fetchAccessContext.mockResolvedValue({ grants: [grant], memberships: [] });
  expect(await render()).toContain("运行固定样例");
  auth.fetchAccessContext.mockResolvedValue({ grants: [grant, { ...grant, effect: "deny" }], memberships: [] });
  expect(await render()).not.toContain("运行固定样例");
  auth.fetchAccessContext.mockResolvedValue({ grants: [grant], memberships: [] });
  vi.stubEnv("FINANCE_THREE_STATEMENT_ENABLED", "false"); expect(await render()).not.toContain("运行固定样例");
  auth.currentUser.mockResolvedValue(null); await expect(render()).rejects.toThrow("redirect:/login");
});
