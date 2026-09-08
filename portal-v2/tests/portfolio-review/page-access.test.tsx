import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const auth = vi.hoisted(() => ({ currentUser: vi.fn(), fetchAccessContext: vi.fn(), isAuthenticated: vi.fn() }));
vi.mock("@/lib/auth-server", () => auth);
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: async () => ({}) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
import Page from "@/app/playground/[skillId]/page";
const render = async (skillId="equity.transaction-comps") => renderToStaticMarkup(await Page({params:Promise.resolve({skillId}),searchParams:Promise.resolve({})}));
beforeEach(() => {
  for (const flag of ["FINANCE_TRANSACTION_COMPS_ENABLED", "FINANCE_PORTFOLIO_DIAGNOSIS_ENABLED", "FINANCE_INVESTMENT_REVIEW_ENABLED", "RUN_PERSISTENCE_ENABLED", "RUN_HISTORY_ENABLED", "RUN_REPLAY_ENABLED", "FINANCE_TRIAL_EVENTS_ENABLED"]) vi.stubEnv(flag, "true");
  auth.currentUser.mockResolvedValue({ id: "member-a", role: "member", status: "active", tier: "free" });
  auth.isAuthenticated.mockResolvedValue(true);
  auth.fetchAccessContext.mockResolvedValue({ grants: [], memberships: [] });
});
afterEach(() => vi.unstubAllEnvs());
it("per-skill page grants are independent, explicit deny wins and flags match cards", async () => {
  expect(await render()).not.toContain('2 / 云端运行');
  const ids = ['equity.transaction-comps','finance.portfolio-diagnosis','finance.investment-review'];
  const flags = ['FINANCE_TRANSACTION_COMPS_ENABLED','FINANCE_PORTFOLIO_DIAGNOSIS_ENABLED','FINANCE_INVESTMENT_REVIEW_ENABLED'];
  for (const [i,id] of ids.entries()) {
    const grant={resourceKind:'skill',resourceId:id,effect:'allow'};
    auth.fetchAccessContext.mockResolvedValue({grants:[grant],memberships:[]});
    const html=await render(id);expect(html).toContain('2 / 云端运行');expect(html).toContain('运行固定样例');
    for(const other of ids.filter(s=>s!==id))expect(await render(other)).not.toContain('运行固定样例');
    auth.fetchAccessContext.mockResolvedValue({grants:[grant,{...grant,effect:'deny'}],memberships:[]});expect(await render(id)).not.toContain('2 / 云端运行');
    auth.fetchAccessContext.mockResolvedValue({grants:[grant],memberships:[]});vi.stubEnv(flags[i],'false');expect(await render(id)).not.toContain('2 / 云端运行');vi.stubEnv(flags[i],'true');
  }
  auth.currentUser.mockResolvedValue(null);await expect(render()).rejects.toThrow('redirect:/login');
});
it('F5 capability catalog routes and cards use exactly the matching skill flag',async()=>{
 const {financeCapabilityRoute,FINANCE_CAPABILITIES}=await import('@/lib/playground/finance-registry');
 const {financeRuntimeState}=await import('@/lib/playground/finance-flags');
 const {FinanceNavigation}=await import('@/components/FinanceNavigation');
 const ids=['equity.transaction-comps','finance.portfolio-diagnosis','finance.investment-review'];
 const flags=['FINANCE_TRANSACTION_COMPS_ENABLED','FINANCE_PORTFOLIO_DIAGNOSIS_ENABLED','FINANCE_INVESTMENT_REVIEW_ENABLED'];
 for(const [i,id] of ids.entries()){
  expect(FINANCE_CAPABILITIES.find(c=>c.skillId===id)?.phase).toBe('F5');expect(financeCapabilityRoute(id)).toBe('/finance/lab?skill='+id);
  expect(financeRuntimeState(id)).toMatchObject({state:'available',live:false});
  const before=renderToStaticMarkup(<FinanceNavigation/>);expect(before).toContain('href="/finance/lab?skill='+id+'"');expect(before).toContain(id);
  vi.stubEnv(flags[i],'false');expect(financeRuntimeState(id)).toMatchObject({state:'planned',live:false});expect(renderToStaticMarkup(<FinanceNavigation/>)).toContain('待开放 · F5');vi.stubEnv(flags[i],'true');
 }
});
