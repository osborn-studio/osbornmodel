// Operator-run production browser smoke. Synthetic credentials are read only from
// a private file; no cookies, tokens, or user content are emitted to the report.
import fs from "node:fs";
import { createHash } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";

const accounts = JSON.parse(fs.readFileSync(process.env.CLOUD_PROBE_ACCOUNTS_FILE, "utf8"));
if (!accounts.every(a => a.email.endsWith("@example.invalid"))) throw new Error("Synthetic accounts required");
const origin = process.env.CLOUD_PROBE_ORIGIN || "https://osbornmodel.com";
let jar = [];
const auth = createServerClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
  cookies: { getAll: () => jar, setAll: list => { jar = list; } },
});
if ((await auth.auth.signInWithPassword(accounts[0])).error) throw new Error("Synthetic sign-in failed");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.addCookies(jar.map(c => ({ name: c.name, value: c.value, url: origin, secure: true, sameSite: "Lax" })));
const evidence = { observedAt: new Date().toISOString(), origin, pages: [], actions: [], blockedHosts: [], hosts: [] };
const hosts = new Set();
await context.route("**/*", route => {
  const host = new URL(route.request().url()).hostname;
  hosts.add(host);
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || /\.(trycloudflare\.com|ngrok(-free)?\.app|ngrok\.io)$/.test(host)) {
    evidence.blockedHosts.push(host); return route.abort();
  }
  return route.continue();
});
const page = await context.newPage();
page.setDefaultTimeout(30_000);
const errors = [];
page.on("pageerror", error => errors.push(error.name));
const failedApiResponses = [];
page.on("response", response => {
  const path = new URL(response.url()).pathname;
  if (path.startsWith("/api/") && response.status() >= 400) failedApiResponses.push({ path, status: response.status() });
});
const digest = text => createHash("sha256").update(text).digest("hex");
async function action(label, fn) {
  try { await fn(); evidence.actions.push({ label, passed: true }); }
  catch (error) { evidence.actions.push({ label, passed: false, error: error.name, diagnostic: error.message.slice(0, 1200) }); }
  console.log(JSON.stringify(evidence.actions.at(-1)));
}
try {
  const routeSource = fs.readFileSync(new URL("../../lib/hub-routes.ts", import.meta.url), "utf8");
  const routes = [...routeSource.split("export const DOMAIN_LABEL")[0].matchAll(/"([^"]+)": "(\/[^"]+)"/g)].map(m => ({ skillId: m[1], path: m[2] }));
  if (routes.length !== 24) throw new Error("Inventory drift");
  for (const item of (process.argv.includes("--actions-only") ? [] : routes)) {
    const beforeErrors = errors.length;
    const response = await page.goto(origin + item.path, { waitUntil: "load" });
    const body = await page.locator("body").innerText();
    const passed = response?.status() === 200 && !page.url().includes("/login") &&
      !body.includes("该模型需要更高套餐") && !body.includes("Application error") && errors.length === beforeErrors;
    evidence.pages.push({ ...item, status: response?.status(), passed, bodySha256: digest(body) });
    console.log(JSON.stringify(evidence.pages.at(-1)));
  }
  await action("skills:24-cards-and-runtime-labels", async () => {
    await page.goto(origin + "/skills", { waitUntil: "load" });
    await expect(page.locator('main a[href^="/skills/"]')).toHaveCount(routes.length);
    await expect(page.getByText("浏览器计算", { exact: true })).toHaveCount(6);
  });
  await action("article-quality:sample-analysis-and-short-text-rejection", async () => {
    await page.goto(origin + "/article-quality", { waitUntil: "load" });
    await page.getByRole("button", { name: "载入示例", exact: true }).click();
    await page.getByRole("button", { name: "开始分析", exact: true }).click();
    await expect(page.getByLabel("分析结果").getByText("等待分析：", { exact: false })).toHaveCount(0);
    await expect(page.getByLabel("分析结果").locator("span").first()).not.toHaveText("0");
    await page.getByLabel("正文内容", { exact: true }).fill("这是一份合成短文。");
    await page.getByRole("button", { name: "开始分析", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("已快速拒绝");
  });
  for (const [path, label, value] of [
    ["/dashboard/market", "供给量（万㎡）", "188"],
    ["/dashboard/operations", "年收入（万元）", "24600"],
  ]) await action(path + ":recompute-and-browser-persistence", async () => {
    await page.goto(origin + path, { waitUntil: "load" });
    const before = await page.locator(".dash-print-root").innerText();
    await page.getByLabel(label, { exact: true }).fill(value);
    await expect.poll(() => page.locator(".dash-print-root").innerText()).not.toBe(before);
    await page.reload({ waitUntil: "load" });
    await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
  });
  await action("dc-platform:input-changes-valuation", async () => {
    await page.goto(origin + "/dc-platform", { waitUntil: "load" });
    const before = await page.locator(".rf-hero").innerText();
    const field = page.locator('input[type="number"]').nth(1);
    await field.fill(String(Number(await field.inputValue()) * 1.1));
    await expect.poll(() => page.locator(".rf-hero").innerText()).not.toBe(before);
  });
  await action("group-effect:synthetic-record-produces-ledger", async () => {
    await page.goto(origin + "/signals/group-effect", { waitUntil: "load" });
    await page.locator("textarea").fill(JSON.stringify([{ code: "600000.SH", name: "合成验收记录", up: 9, dc: 9, source: "UP_TOP3", firstDate: 20260904, lastDate: 20260905 }]));
    await page.getByRole("button", { name: "应用", exact: true }).click();
    await expect(page.getByText("合成验收记录", { exact: true }).first()).toBeVisible();
  });
  for (const width of [320, 768, 1024, 1440]) await action("skills:layout-" + width, async () => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(origin + "/skills", { waitUntil: "load" });
    await expect(page.getByRole("heading", { name: "技能全集" })).toBeVisible();
    const dims = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(dims.scroll).toBeLessThanOrEqual(dims.client + 1);
    if (width === 1440 && process.env.CLOUD_PROBE_SCREENSHOT) await page.screenshot({ path: process.env.CLOUD_PROBE_SCREENSHOT, fullPage: false });
  });
} finally {
  evidence.hosts = [...hosts].sort();
  evidence.pageErrors = errors;
  evidence.failedApiResponses = failedApiResponses;
  if (process.env.CLOUD_PROBE_OUTPUT) fs.writeFileSync(process.env.CLOUD_PROBE_OUTPUT, JSON.stringify(evidence, null, 2));
  await browser.close();
}
if (evidence.pages.some(x => !x.passed) || evidence.actions.some(x => !x.passed) || evidence.blockedHosts.length || errors.length || failedApiResponses.length) process.exitCode = 1;
