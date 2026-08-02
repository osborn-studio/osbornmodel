import { expect, test, type Page, type TestInfo } from "@playwright/test";

function observeRuntime(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(`console:${message.type()}:${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror:${error.message}`));
  page.on("requestfailed", (request) => problems.push(`requestfailed:${request.method()} ${request.url()} ${request.failure()?.errorText}`));
  return problems;
}

async function login(page: Page) {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (!email || !password) throw new Error("E2E_EMAIL and E2E_PASSWORD are required");
  await page.goto("/login?from=/dcf");
  await page.getByPlaceholder("you@example.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(password);
  await page.getByRole("button", { name: "进入工作台" }).click();
  await expect(page).toHaveURL(/\/dcf$/);
  await page.waitForLoadState("networkidle");
}

const variant = { ev: 120, equity: 100, perShare: 10, pvExplicit: 30, pvTerminal: 90, terminalPctEv: 0.75 };
const degradedDcf = {
  company: "测试公司", currency: "CNY", asOf: "2026-08",
  decomposition: {
    revenueLines: [{ name: "主营业务", baseRevenue: 100, cagr: 0.05, note: "" }],
    costStructure: { grossMarginPct: 0.4, sgaPct: 0.15, rdPct: 0.05, sbcPct: 0.02, daPct: 0.05, capexPct: 0.05, wcPctOfRev: 0.1, taxRate: 0.25, note: "" },
  },
  assumptions: { wacc: 0.1, terminalG: 0.03, forecastYears: 8, sharesDiluted: 10, netDebt: 20, exitEvEbitda: 12, currencyUnit: "亿" },
  forecast: [],
  valuation: { fcff: variant, ebitda: { ...variant, perShare: 9 }, adjusted: { ...variant, perShare: 11 }, exSbc: { ...variant, perShare: 8 }, rangePerShare: { min: 8, median: 9.5, max: 11 } },
  freshData: {
    entity: "测试公司", asOf: "2026-08-02", query: "测试公司 最新财报", attemptedAt: "2026-08-02T12:00:00.000Z", completedAt: "2026-08-02T12:00:01.000Z",
    provider: "unconfigured", status: "degraded", degradationReason: "SEARCH_NOT_CONFIGURED", provenanceId: "fd-browser-1", facts: [],
  },
};

test("DCF 明确展示新鲜数据降级及持久证据编号", async ({ page }, testInfo: TestInfo) => {
  const problems = observeRuntime(page);
  await page.route("**/api/dcf", async (route) => {
    expect(route.request().method()).toBe("POST");
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(degradedDcf) });
  });
  await login(page);
  await page.getByPlaceholder("如：宁德时代 / Apple / 比亚迪…").fill("测试公司");
  await page.getByRole("button", { name: "生成估值" }).click();
  await expect(page.getByText("最新资料服务已降级")).toBeVisible();
  await expect(page.getByText(/估值仍已生成.*人工复核/)).toBeVisible();
  await expect(page.getByText("证据 fd-browser-1")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("dcf-fresh-data-degraded.png"), fullPage: true });
  expect(problems).toEqual([]);
});
