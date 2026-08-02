import { expect, test, type Page, type TestInfo } from "@playwright/test";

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
  await page.goto("/login?from=/research/ma-scan");
  await page.getByPlaceholder("you@example.com").fill(email);
  await page.getByPlaceholder("••••••••").fill(password);
  await page.getByRole("button", { name: "进入工作台" }).click();
  await expect(page).toHaveURL(/\/research\/ma-scan$/);
}

test("network retry reuses one durable job and explicit cancel reaches a terminal state", async ({ page }, testInfo: TestInfo) => {
  const problems = observeRuntime(page);
  const jobId = "queue-e2e-job-1";
  let postCount = 0;
  let getCount = 0;
  let firstKey = "";
  let cancelled = false;

  await page.route("**/api/research/jobs?*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    getCount += 1;
    const jobs = postCount < 2 ? [] : [{
      id: jobId,
      company: "并购追踪 · 锂电池",
      status: cancelled ? "cancelled" : "queued",
      stage: null,
      progress: 0,
      createdAt: "2026-08-02T12:00:00.000Z",
      queue: {
        state: cancelled ? "cancelled" : "queued",
        attempts: 0,
        maxAttempts: 3,
        nextRunAt: 1_785_672_000_000,
        cancelable: !cancelled,
      },
    }];
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ jobs }) });
  });
  await page.route("**/api/research/jobs", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    postCount += 1;
    const body = route.request().postDataJSON() as { idempotencyKey: string };
    expect(body.idempotencyKey).toMatch(/^research:[0-9a-f-]{36}$/);
    if (postCount === 1) {
      firstKey = body.idempotencyKey;
      await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "暂时不可用" }) });
      return;
    }
    expect(body.idempotencyKey).toBe(firstKey);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ jobId, deduplicated: true }) });
  });
  await page.route(`**/api/research/jobs/${jobId}`, async (route) => {
    expect(route.request().method()).toBe("DELETE");
    cancelled = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ job: { id: jobId, status: "cancelled" } }),
    });
  });

  await login(page);
  await expect.poll(() => getCount).toBeGreaterThan(0); // client effect proves hydration before form input
  await page.getByPlaceholder("锂电池").fill("锂电池");
  await page.getByRole("button", { name: "发起研究" }).click();
  await expect(page.getByText("暂时不可用")).toBeVisible();
  await page.getByRole("button", { name: "发起研究" }).click();
  await expect(page.getByText("网络重试已复用原任务，没有重复创建。")).toBeVisible();
  const jobSurface = testInfo.project.name.startsWith("mobile")
    ? page.getByRole("article")
    : page.getByRole("table");
  await expect(jobSurface.getByText("等待投递 · 上限 3 次")).toBeVisible();
  await page.getByRole("button", { name: "取消任务" }).click();
  await expect(jobSurface.getByText("投递已取消")).toBeVisible();
  await expect(page.getByText("任务已取消；在途执行的旧租约已失效，后续结果不会写入。")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("research-queue-controls.png"), fullPage: true });
  expect(postCount).toBe(2);
  expect(problems.filter((problem) => problem !== "console:error:Failed to load resource: the server responded with a status of 502 (Bad Gateway)")).toEqual([]);
});
