// RM-2 Task 5（plan §9 Step 3，sha 027f2125）：shadow-smoke 工具契约。
// 门禁状态：Gates B1/B2 仍关闭 —— 本测试只对 127.0.0.1 上的进程内 fixture 实例
// 端到端验证脚本本身，绝不触碰任何云端/生产资源。
//
// 覆盖（任务合同点名的四类）：
//   1. 全绿路径：真实 createApp + 真实持久化队列/worker 池/runJob（MockLlm fixture）→ 全部 journeys 通过；
//   2. 401 失守检测：完全不鉴权的实例 → auth-401 检查必须红；
//   3. golden 漂移检测：篡改 /dcf/recompute 输出 → dcf-golden 检查必须红；
//   4. trycloudflare 拒绝：任何含 trycloudflare 的 ORIGIN 在发出任何网络请求之前被拒。
// 另：--wait-restart 语义（/ready 503→200 翻转观察）单测两个方向。
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { runJob } from "../src/pipeline/run";
import { MockLlm } from "../src/providers/mock";
import { createSqliteQueue } from "../src/queue/sqlite-queue";
import { QueueWorkerPool } from "../src/queue/worker";
import { createApp } from "../src/routes";
import {
  assertOriginAllowed,
  GOLDEN_DCF_ASSUMPTIONS,
  runShadowSmoke,
  waitForReadyFlip,
} from "../scripts/rm2/shadow-smoke";

const BEARER = "rm2-fixture-bearer-not-a-secret";

// 与 tests/api.test.ts 同款的合法 mock 回复（deck / §A DCF JSON）。
const DECK_JSON = JSON.stringify({
  title: "T",
  subtitle: "S",
  slides: [{ title: "封面", bullets: ["a"] }],
});
const DCF_JSON = JSON.stringify({
  revenueLines: [{ name: "白酒", baseRevenue: 1200, cagr: 0.1 }],
  grossMarginPct: 0.9,
  wacc: 0.09,
  terminalG: 0.03,
  sharesDiluted: 12,
  currency: "CNY",
  currencyUnit: "亿",
});
const ENTITY_JSON = JSON.stringify({
  canonicalName: "RM2 冒烟合成样本公司",
  listed: false,
  summary: "shadow-smoke fixture 专用合成主体",
  isManufacturing: false,
  ambiguous: false,
});
const SECTION_MD = "## 概述\n- RM2-SMOKE-FIXTURE-SECTION-BODY-must-not-leak";

/** 真实应用 fixture：createApp + 真实队列/流水线，providers 全部 mock，无任何外呼。 */
function fixtureApp(opts: { apiKey?: string } = {}) {
  const db = new Db(":memory:");
  const primary = new MockLlm([
    { match: "确认公司主体", reply: ENTITY_JSON },
    { match: "撰写本章节", reply: SECTION_MD },
    { match: "DCF", reply: DCF_JSON },
    { match: "项目资料", reply: DECK_JSON },
  ]);
  const verifier = new MockLlm([
    { match: "复核", reply: JSON.stringify({ status: "verified", notes: "ok" }) },
  ]);
  // RM-3A：进程内 FIFO 已被持久化队列 + worker 池取代；冒烟仍然跑**真实**的那条路径。
  const queue = createSqliteQueue(db, { defaultMaxAttempts: 1 });
  const pool = new QueueWorkerPool({
    queue,
    owner: "rm2-smoke-fixture",
    concurrency: 2,
    leaseMs: 30_000,
    pollMs: 20,
    run: async (lease) => {
      await runJob(lease.jobId, { db, primary, verifier, search: undefined, jobTimeoutMs: 30_000 });
      const job = db.getJob(lease.jobId);
      return job?.status === "done"
        ? { status: "done" as const }
        : { status: "failed" as const, error: job?.error ?? "unknown" };
    },
  });
  pool.start();
  return createApp({
    db,
    enqueue: (id) => {
      queue.enqueue({ jobId: id, payload: db.getJob(id)?.input_json ?? "{}" });
      pool.notify();
    },
    apiKey: opts.apiKey ?? BEARER,
    primary,
    search: undefined, // providers unconfigured：typed provider-failure 分类探针的前提
    ready: () => true,
    bridgeExpired: () => false,
  });
}

type Fetchable = (req: Request) => Response | Promise<Response>;

const servers: Array<{ close: (cb: () => void) => void }> = [];
function listen(fetch: Fetchable): Promise<string> {
  return new Promise((resolve) => {
    const server = serve({ fetch: fetch as never, hostname: "127.0.0.1", port: 0 }, (info: AddressInfo) => {
      resolve(`http://127.0.0.1:${info.port}`);
    });
    servers.push(server as never);
  });
}
afterAll(async () => {
  for (const s of servers) await new Promise<void>((r) => s.close(() => r()));
});

describe("rm2 shadow-smoke · origin guard", () => {
  it("trycloudflare 起源被拒（大小写不敏感、host 与全串都查）", () => {
    expect(() => assertOriginAllowed("https://x.trycloudflare.com")).toThrow(/trycloudflare/i);
    expect(() => assertOriginAllowed("https://X.TryCloudFlare.com")).toThrow(/trycloudflare/i);
    expect(() => assertOriginAllowed("https://ok.example.com/?via=trycloudflare")).toThrow(/trycloudflare/i);
    expect(() => assertOriginAllowed("http://127.0.0.1:8990")).not.toThrow();
    expect(() => assertOriginAllowed("https://osbornmodel-backend.onrender.com")).not.toThrow();
  });

  it("非 http(s)/非法 ORIGIN 一律拒绝", () => {
    expect(() => assertOriginAllowed("")).toThrow();
    expect(() => assertOriginAllowed("not a url")).toThrow();
    expect(() => assertOriginAllowed("ftp://example.com")).toThrow();
  });

  it("runShadowSmoke 对 trycloudflare 起源在任何网络调用之前拒绝", async () => {
    let called = 0;
    const spy = (async () => {
      called++;
      throw new Error("network must not be touched");
    }) as unknown as typeof fetch;
    await expect(
      runShadowSmoke({ origin: "https://x.TryCloudflare.com", bearer: "b", fetchImpl: spy }),
    ).rejects.toThrow(/trycloudflare/i);
    expect(called).toBe(0);
  });
});

describe("rm2 shadow-smoke · fixture 实例端到端", () => {
  it(
    "全绿路径：全部 journeys 通过，报告不含 secret / payload 正文",
    { timeout: 60_000 },
    async () => {
      const origin = await listen(fixtureApp().fetch);
      const report = await runShadowSmoke({
        origin,
        bearer: BEARER,
        skipJobs: false,
        jobTimeoutMs: 30_000,
        jobPollIntervalMs: 100,
      });

      expect(report.failures).toEqual([]);
      expect(report.ok).toBe(true);

      const ids = report.checks.map((c) => c.id);
      for (const required of [
        "health",
        "ready",
        "auth-401",
        "search",
        "provider-failure-typed",
        "fresh-data",
        "pitch",
        "dcf-generate",
        "dcf-golden",
        "jobs-journey",
        "history",
      ]) {
        expect(ids, `缺少检查项 ${required}`).toContain(required);
      }
      for (const c of report.checks) {
        if (!c.skipped) expect(c.ok, `${c.id} 应通过：${c.detail ?? ""}`).toBe(true);
      }

      // golden 输出以摘要形式记录（sha256），绝不携带正文
      const golden = report.checks.find((c) => c.id === "dcf-golden");
      expect(golden?.digestSha256).toMatch(/^[0-9a-f]{64}$/);

      // 泄漏红线：bearer、报告 HTML、章节正文、deck 内容一律不得出现在报告 JSON 里
      const serialized = JSON.stringify(report);
      expect(serialized).not.toContain(BEARER);
      expect(serialized).not.toContain("<html");
      expect(serialized).not.toContain("RM2-SMOKE-FIXTURE-SECTION-BODY");
      expect(serialized).not.toContain("封面");
      expect(report.originHost).toBe("127.0.0.1");
    },
  );

  it("401 失守检测：完全无鉴权的实例 → auth-401 红", async () => {
    const open = new Hono();
    open.get("/health", (c) => c.json({ ok: true }));
    open.get("/ready", (c) => c.json({ ready: true, bridgeExpired: false }));
    open.all("*", (c) => c.json({ anything: "goes" }));
    const origin = await listen(open.fetch);

    const report = await runShadowSmoke({ origin, bearer: "whatever", skipJobs: true });
    expect(report.ok).toBe(false);
    expect(report.failures).toContain("auth-401");
  });

  it("错误 bearer 预期：鉴权 journeys 红而非静默通过；jobs-journey 标记 skipped", async () => {
    const origin = await listen(fixtureApp({ apiKey: "a-different-key" }).fetch);
    const report = await runShadowSmoke({ origin, bearer: BEARER, skipJobs: true });
    expect(report.ok).toBe(false);
    expect(report.failures).toContain("search");
    const jobs = report.checks.find((c) => c.id === "jobs-journey");
    expect(jobs?.skipped).toBe(true);
  });

  it("重定向不跟随：/health 302 到别处 → 检查红，重定向目标零请求（防 trycloudflare 二跳）", async () => {
    // codex P1（round 1）：fetch 默认跟随重定向，允许被批准起源把冒烟流量 302 到
    // 未批准的地方（含 quick tunnel）。契约：脚本永不跟随重定向，3xx 即失败。
    let targetHits = 0;
    const target = new Hono();
    target.all("*", (c) => {
      targetHits++;
      return c.json({ ok: true, ready: true, bridgeExpired: false });
    });
    const targetOrigin = await listen(target.fetch);

    const redirecting = new Hono();
    redirecting.all("*", (c) => c.redirect(`${targetOrigin}${new URL(c.req.url).pathname}`, 302));
    const origin = await listen(redirecting.fetch);

    const report = await runShadowSmoke({ origin, bearer: BEARER, skipJobs: true });
    expect(report.ok).toBe(false);
    expect(report.failures).toContain("health");
    expect(targetHits).toBe(0);
  });

  it("响应载荷不得进入 detail/日志：/ready 返回字符串 bridgeExpired → 只标记 INVALID", async () => {
    // codex P1（round 1）：响应可控内容曾被插值进 detail 并先于报告红线打到 stderr。
    const MARKER = "PAYLOAD-MARKER-must-not-leak-XYZ";
    const evil = new Hono();
    evil.get("/health", (c) => c.json({ ok: true }));
    evil.get("/ready", (c) => c.json({ ready: true, bridgeExpired: MARKER }));
    evil.all("*", (c) => c.json({ error: "未鉴权" }, 401));
    const origin = await listen(evil.fetch);

    const logged: string[] = [];
    const report = await runShadowSmoke({
      origin,
      bearer: BEARER,
      skipJobs: true,
      log: (line) => logged.push(line),
    });
    expect(report.failures).toContain("ready"); // 非 boolean bridgeExpired = 契约失败
    expect(JSON.stringify(report)).not.toContain(MARKER);
    expect(logged.join("\n")).not.toContain(MARKER);
  });

  it("响应头不得进入 detail/日志：report 的 Content-Type 携带标记 → 不泄漏", { timeout: 60_000 }, async () => {
    // codex P1（round 2）：Content-Type 是服务端可控头，曾被原样插值进 detail。
    const MARKER = "HEADER-MARKER-must-not-leak-QQ";
    const app = fixtureApp();
    const reflecting: Fetchable = async (req) => {
      const res = await app.fetch(req);
      if (/\/jobs\/[^/]+\/report$/.test(new URL(req.url).pathname) && res.status === 200) {
        const body = await res.text();
        return new Response(body, { status: 200, headers: { "Content-Type": `text/html; ${MARKER}` } });
      }
      return res;
    };
    const origin = await listen(reflecting);
    const logged: string[] = [];
    const report = await runShadowSmoke({
      origin,
      bearer: BEARER,
      skipJobs: false,
      jobTimeoutMs: 30_000,
      jobPollIntervalMs: 100,
      log: (line) => logged.push(line),
    });
    expect(JSON.stringify(report)).not.toContain(MARKER);
    expect(logged.join("\n")).not.toContain(MARKER);
  });

  it("golden 漂移检测：篡改 fcffAdj（BASE 无 nonRecurring 时应等于 fcff）→ dcf-golden 红", async () => {
    // codex P1（round 1）：tests/dcf-engine.test.ts 断言无 nonRecurring 时
    // forecast[0].fcffAdj ≈ fcff —— shadow golden 不得弱于权威测试。
    const app = fixtureApp();
    const tampered: Fetchable = async (req) => {
      const res = await app.fetch(req);
      if (new URL(req.url).pathname === "/dcf/recompute" && res.status === 200) {
        const j = (await res.json()) as { forecast: Array<{ fcffAdj: number }> };
        j.forecast[0].fcffAdj += 5;
        return new Response(JSON.stringify(j), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return res;
    };
    const origin = await listen(tampered);
    const report = await runShadowSmoke({ origin, bearer: BEARER, skipJobs: true });
    expect(report.ok).toBe(false);
    expect(report.failures).toContain("dcf-golden");
  });

  it("golden 漂移检测：篡改 /dcf/recompute 的 perShare → dcf-golden 红", async () => {
    const app = fixtureApp();
    const tampered: Fetchable = async (req) => {
      const res = await app.fetch(req);
      if (new URL(req.url).pathname === "/dcf/recompute" && res.status === 200) {
        const j = (await res.json()) as { valuation: { fcff: { perShare: number } } };
        j.valuation.fcff.perShare += 1; // 无声的财务漂移必须被抓住
        return new Response(JSON.stringify(j), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return res;
    };
    const origin = await listen(tampered);
    const report = await runShadowSmoke({ origin, bearer: BEARER, skipJobs: true });
    expect(report.ok).toBe(false);
    expect(report.failures).toContain("dcf-golden");
  });
});

describe("rm2 shadow-smoke · --wait-restart 语义", () => {
  it("/ready 503→200 翻转视为一次成功重启观察", async () => {
    let hits = 0;
    const flip = new Hono();
    flip.get("/ready", (c) => {
      hits++;
      return hits <= 2
        ? c.json({ ready: false, bridgeExpired: false }, 503)
        : c.json({ ready: true, bridgeExpired: false });
    });
    const origin = await listen(flip.fetch);
    const res = await waitForReadyFlip(origin, {
      pollIntervalMs: 20,
      notReadyTimeoutMs: 2_000,
      readyTimeoutMs: 2_000,
    });
    expect(res.ok).toBe(true);
  });

  it("从未观察到离线 → 有界超时后失败（不无限等待）", async () => {
    const always = new Hono();
    always.get("/ready", (c) => c.json({ ready: true, bridgeExpired: false }));
    const origin = await listen(always.fetch);
    const res = await waitForReadyFlip(origin, {
      pollIntervalMs: 20,
      notReadyTimeoutMs: 200,
      readyTimeoutMs: 200,
    });
    expect(res.ok).toBe(false);
  });
});

describe("rm2 shadow-smoke · golden fixture 来源", () => {
  it("GOLDEN_DCF_ASSUMPTIONS 与 tests/dcf-engine.test.ts 的 BASE 完全一致（不发明新 golden）", () => {
    expect(GOLDEN_DCF_ASSUMPTIONS).toEqual({
      revenueLines: [
        { name: "主营", baseRevenue: 100, cagr: 0.1 },
        { name: "次要", baseRevenue: 50, cagr: 0.05 },
      ],
      grossMarginPct: 0.6,
      sgaPct: 0.2,
      rdPct: 0.05,
      sbcPct: 0.03,
      daPct: 0.04,
      capexPct: 0.05,
      wcPctOfRev: 0.1,
      taxRate: 0.25,
      wacc: 0.1,
      terminalG: 0.03,
      forecastYears: 8,
      sharesDiluted: 100,
      netDebt: 200,
      exitEvEbitda: 12,
      currency: "CNY",
      currencyUnit: "亿",
    });
  });
});
