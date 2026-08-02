import { expect, test, type Page, type TestInfo } from "@playwright/test";

const DRIFT_RUN = "40000000-0000-4000-8000-000000000001";
const UNAVAILABLE_RUN = "40000000-0000-4000-8000-000000000002";

function observeRuntime(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(`console:${message.type()}:${message.text()}`);
    }
  });
  page.on("pageerror", (error) => problems.push(`pageerror:${error.message}`));
  page.on("requestfailed", (request) => problems.push(`requestfailed:${request.method()} ${request.url()} ${request.failure()?.errorText}`));
  return problems;
}

async function login(page: Page) {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (!email || !password) throw new Error("E2E_EMAIL and E2E_PASSWORD are required");
  await page.goto("/login?from=/models/income-hold");
  await page.getByPlaceholder("you@example.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(password);
  await page.getByRole("button", { name: "进入工作台" }).click();
  await expect(page).toHaveURL(/\/models\/income-hold$/);
}

function mockedDetail(id: string, replayResult: "drifted" | "unavailable") {
  return {
    schemaVersion: "1.0.0",
    run: {
      id,
      userId: "10000000-0000-4000-8000-000000000001",
      modelId: "income-hold",
      modelName: "收益型物业持有模型",
      modelVersion: "0.9.0",
      versionStatus: replayResult === "unavailable" ? "blocked" : "active",
      engineArtifactDigest: `sha256:${"a".repeat(64)}`,
      status: replayResult === "unavailable" ? "failed" : "succeeded",
      createdAt: "2026-08-02T12:00:00.000Z",
      completedAt: "2026-08-02T12:00:01.000Z",
      submittedInput: {}, effectiveInput: { rent_psm_month: 120 }, defaultsApplied: {},
      effectiveConfig: { canonicalization: "jcs-v8-v1" },
      result: replayResult === "unavailable" ? null : { outputs: { levered_irr: 0.21 } },
      resultDisplaySummary: replayResult === "unavailable" ? null : { levered_irr: 0.21 },
      inputSchemaVersion: "1.0.0", outputSchemaVersion: replayResult === "unavailable" ? null : "1.0.0",
      hashes: {
        request: `sha256:${"1".repeat(64)}`, input: `sha256:${"2".repeat(64)}`,
        output: replayResult === "unavailable" ? null : `sha256:${"3".repeat(64)}`,
        config: `sha256:${"4".repeat(64)}`, snapshots: `sha256:${"5".repeat(64)}`,
        provenance: `sha256:${"6".repeat(64)}`, executionManifest: `sha256:${"7".repeat(64)}`,
      },
      provenanceStatus: "not_applicable", missingProvenance: [],
      runtimeManifest: { runtime: "edge-v8", replayMode: "offline-no-snapshots" },
      replayOfRunId: "20000000-0000-4000-8000-000000000001",
      replayResult,
      replayDiff: replayResult === "drifted"
        ? [{ path: "/outputs/levered_irr", saved: 0.2, replayed: 0.21 }]
        : [],
      replayUnavailableReason: replayResult === "unavailable" ? "artifact_blocked" : null,
      errorCode: replayResult === "unavailable" ? "ARTIFACT_UNAVAILABLE" : null,
      errorStage: replayResult === "unavailable" ? "preflight" : null,
      safeErrorMessage: replayResult === "unavailable" ? "模型制品不可用" : null,
    },
  };
}

test("run → history → detail → offline replay journey is clean", async ({ page }, testInfo: TestInfo) => {
  const problems = observeRuntime(page);
  await login(page);

  const saved = page.getByRole("link", { name: "查看证据与重放" });
  await expect(saved).toBeVisible({ timeout: 15_000 });
  await saved.click();
  await expect(page.getByRole("heading", { name: /收购持有型/ })).toBeVisible();
  await expect(page.getByText("哈希证据")).toBeVisible();

  await page.getByRole("button", { name: "按原版本重放" }).click();
  const replayLink = page.getByRole("link", { name: "查看新运行" });
  await expect(replayLink).toBeVisible({ timeout: 15_000 });
  await replayLink.click();
  await expect(page.getByText("重放：identical")).toBeVisible();

  await page.goto("/history");
  await expect(page.getByRole("heading", { name: "我的运行历史" })).toBeVisible();
  await expect(page.getByText("完全一致").first()).toBeVisible();
  await page.getByText("旧操作记录（不可复现）").click();
  await page.screenshot({ path: testInfo.outputPath("run-history.png"), fullPage: true });
  expect(problems).toEqual([]);
});

test("drift, unavailable and legacy states are explicit on desktop/mobile", async ({ page }, testInfo: TestInfo) => {
  const problems = observeRuntime(page);
  await login(page);
  await expect(page.getByRole("link", { name: "查看证据与重放" })).toBeVisible({ timeout: 15_000 });

  await page.route(`**/api/runs/${DRIFT_RUN}`, (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: { "cache-control": "private, no-store" },
    body: JSON.stringify(mockedDetail(DRIFT_RUN, "drifted")),
  }));
  await page.goto(`/history/runs/${DRIFT_RUN}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("重放结果与保存结果不一致；历史真值未被覆盖。")).toBeVisible();
  await page.getByText("重放字段差异（JSON Pointer）").click();
  await expect(page.getByText("/outputs/levered_irr")).toBeVisible();

  await page.route(`**/api/runs/${UNAVAILABLE_RUN}`, (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: { "cache-control": "private, no-store" },
    body: JSON.stringify(mockedDetail(UNAVAILABLE_RUN, "unavailable")),
  }));
  await page.goto(`/history/runs/${UNAVAILABLE_RUN}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("不可重放：artifact_blocked")).toBeVisible();
  await expect(page.getByRole("button", { name: "按原版本重放" })).toHaveCount(0);

  await page.route("**/api/history?*", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      scope: "self",
      items: [{
        id: "legacy-1", user_id: "10000000-0000-4000-8000-000000000001",
        kind: "model_run", title: "旧测算", content: {}, source_ref: null,
        embedding: null, created_at: "2026-07-01T00:00:00.000Z",
      }],
    }),
  }));
  await page.goto("/history");
  await page.getByText("旧操作记录（不可复现）").click();
  await expect(page.getByText("旧记录 · 版本未知 · 来源不可用 · 不可重放")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("run-states.png"), fullPage: true });
  expect(problems).toEqual([]);
});
