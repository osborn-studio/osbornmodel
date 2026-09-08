import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  context: vi.fn(),
  client: vi.fn(),
  state: vi.fn(),
  entitled: vi.fn(),
  AccessError: class extends Error {
    constructor(
      public status: 401 | 403,
      message: string,
    ) {
      super(message);
    }
  },
}));
vi.mock("@/lib/auth-server", () => ({
  currentUser: mocks.user,
  fetchAccessContext: mocks.context,
  assertEntitled: mocks.entitled,
  AccessError: mocks.AccessError,
}));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: mocks.client }));
vi.mock("@/lib/playground/finance-flags", () => ({
  financeRuntimeState: mocks.state,
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw Error("redirect:" + path);
  },
  notFound: () => {
    throw Error("not-found");
  },
}));
import Page from "@/app/playground/[skillId]/page";
import LegacyLab from "@/app/finance/lab/page";
import LegacyFinance from "@/app/finance/page";
import { loadExperiences } from "@/lib/experience/server";
import { FINANCE_CAPABILITIES } from "@/lib/playground/finance-registry";
import { EXTENDED_SKILLS } from "@/lib/finance-lab-v2/catalog";
const ids = [
  ...FINANCE_CAPABILITIES.map((s) => s.skillId),
  ...EXTENDED_SKILLS.map((s) => s.id),
];
const grant = (id: string) => ({
  resourceKind: "skill",
  resourceId: id,
  effect: "allow",
  subjectUserId: "member",
});
const page = (
  skillId = "equity.trading-comps",
  query: { runId?: string; mode?: string } = {},
) =>
  Page({
    params: Promise.resolve({ skillId }),
    searchParams: Promise.resolve(query),
  });
const html = async (skillId = "equity.trading-comps") =>
  renderToStaticMarkup(await page(skillId));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.entitled.mockResolvedValue({});
  vi.stubEnv("VERCEL", "");
  mocks.user.mockResolvedValue({ id: "member", status: "active", role: null });
  mocks.state.mockReturnValue({ state: "available" });
  mocks.client.mockResolvedValue({});
  mocks.context.mockResolvedValue({ grants: ids.map(grant), memberships: [] });
});
afterEach(() => vi.unstubAllEnvs());
it("anonymous user redirects before any grant lookup", async () => {
  mocks.user.mockResolvedValue(null);
  await expect(page()).rejects.toThrow("redirect:/login");
  expect(mocks.context).not.toHaveBeenCalled();
});
it("loads grants once and renders only the exact requested workspace", async () => {
  const result = await html();
  expect(result).toContain("运行当前输入");
  expect(result).not.toContain("data-skill=");
  expect(mocks.context).toHaveBeenCalledOnce();
  expect(mocks.user).toHaveBeenCalledOnce();
});
it("inactive admin and explicit deny never receive run controls", async () => {
  mocks.user.mockResolvedValue({
    id: "member",
    status: "disabled",
    role: "admin",
  });
  expect(await html()).not.toContain("运行当前输入");
  mocks.user.mockResolvedValue({ id: "member", status: "active", role: null });
  mocks.context.mockResolvedValue({
    grants: [
      grant("equity.trading-comps"),
      { ...grant("equity.trading-comps"), effect: "deny" },
    ],
    memberships: [],
  });
  expect(await html()).toContain("需要授权");
});
it("flags close the workspace despite an existing grant", async () => {
  mocks.state.mockReturnValue({ state: "planned" });
  expect(await html()).toContain("暂未开放");
  expect(await html()).not.toContain("运行当前输入");
});
it("extensions preserve Vercel, persistence, history, replay, event and exact-skill gates", async () => {
  for (const key of [
    "FINANCE_LAB_V2_CALCULATIONS_ENABLED",
    "FINANCE_LAB_V2_RESEARCH_ENABLED",
    "RUN_PERSISTENCE_ENABLED",
    "RUN_HISTORY_ENABLED",
    "RUN_REPLAY_ENABLED",
    "FINANCE_TRIAL_EVENTS_ENABLED",
  ])
    vi.stubEnv(key, "true");
  const count = async () =>
    (await loadExperiences()).filter(
      (s) => s.family === "finance" && s.state !== "unavailable",
    ).length;
  expect(await count()).toBe(10);
  vi.stubEnv("VERCEL", "1");
  expect(await count()).toBe(29);
  mocks.context.mockResolvedValue({
    grants: [grant("equity.dcf-workbook")],
    memberships: [],
  });
  expect(
    (await loadExperiences())
      .filter((s) => s.family === "finance" && s.state === "ready")
      .map((s) => s.id),
  ).toEqual(["equity.dcf-workbook"]);
  vi.stubEnv("RUN_REPLAY_ENABLED", "false");
  expect(await count()).toBe(24);
});
it("legacy links preserve skill and valid run while directory aliases converge", async () => {
  const runId = "11111111-1111-4111-8111-111111111111";
  await expect(
    LegacyLab({
      searchParams: Promise.resolve({ skill: "equity.dcf-workbook", runId }),
    }),
  ).rejects.toThrow("redirect:/playground/equity.dcf-workbook?runId=" + runId);
  await expect(
    LegacyLab({
      searchParams: Promise.resolve({
        skill: "equity.dcf-workbook",
        runId: "bad",
      }),
    }),
  ).rejects.toThrow("redirect:/playground/equity.dcf-workbook");
  await expect(
    LegacyFinance({ searchParams: Promise.resolve({}) }),
  ).rejects.toThrow("redirect:/?category=finance");
  await expect(
    LegacyFinance({
      searchParams: Promise.resolve({ skill: "research.company-update" }),
    }),
  ).rejects.toThrow("redirect:/playground/research.company-update");
  await expect(
    LegacyLab({
      searchParams: Promise.resolve({ skill: ["equity.dcf-workbook"] }),
    }),
  ).rejects.toThrow("redirect:/?category=finance");
});
it("unknown workspace is a 404 rather than a fallback skill", async () => {
  await expect(page("unknown")).rejects.toThrow("not-found");
});

it("quality mode keeps its own exact entitlement contract independent of standard finance flags", async () => {
  mocks.state.mockReturnValue({ state: "planned" });
  const result = renderToStaticMarkup(
    await page("finance.earnings-interpretation", { mode: "quality" }),
  );
  expect(result).toContain("财报质量核查");
  expect(result).toContain("运行当前输入");
  expect(mocks.entitled).toHaveBeenCalledWith(
    "skill",
    "finance.earnings-interpretation",
  );
  mocks.entitled.mockRejectedValue(new mocks.AccessError(403, "forbidden"));
  const denied = renderToStaticMarkup(
    await page("finance.earnings-interpretation", { mode: "quality" }),
  );
  expect(denied).toContain("需要授权");
  expect(denied).not.toContain("运行当前输入");
});
