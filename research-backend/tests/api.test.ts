import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { MockLlm } from "../src/providers/mock";
import { createSqliteQueue } from "../src/queue/sqlite-queue";
import { createApp } from "../src/routes";

function setup(opts?: { primary?: MockLlm; search?: import("../src/providers/types").SearchProvider }) {
  const db = new Db(":memory:");
  const enqueued: string[] = [];
  const app = createApp({ db, enqueue: (id) => { enqueued.push(id); }, apiKey: "secret", primary: opts?.primary, search: opts?.search });
  const auth = { Authorization: "Bearer secret" };
  return { db, enqueued, app, auth };
}

function queueBackedSetup() {
  const db = new Db(":memory:");
  const queue = createSqliteQueue(db, { now: () => 1_000 });
  const app = createApp({
    db,
    enqueue: (jobId, idempotencyKey) => {
      const job = db.getJob(jobId)!;
      return queue.enqueue({ jobId, payload: job.input_json ?? "{}", idempotencyKey });
    },
    cancel: (jobId) => db.transaction(() => {
      const cancelled = queue.cancel(jobId);
      if (cancelled) db.updateJob(jobId, { status: "cancelled", stage: null, error: null });
      return cancelled;
    }),
    queueStatus: (jobId) => queue.get(jobId),
    apiKey: "secret",
  });
  return { app, auth: { Authorization: "Bearer secret" }, db, queue };
}

describe("API", () => {
  it("无 bearer → 401", async () => {
    const { app } = setup();
    expect((await app.request("/jobs")).status).toBe(401);
    expect((await app.request("/jobs", { method: "POST" })).status).toBe(401);
  });
  it("health 无需鉴权", async () => {
    const { app } = setup();
    expect((await app.request("/health")).status).toBe(200);
  });
  it("POST /jobs 创建并入队", async () => {
    const { app, auth, db, enqueued } = setup();
    const res = await app.request("/jobs", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "宁德时代", notes: "产能" }),
    });
    expect(res.status).toBe(201);
    const { jobId } = await res.json();
    expect(db.getJob(jobId)!.company).toBe("宁德时代");
    expect(enqueued).toEqual([jobId]);
  });
  it("POST /jobs 同一幂等键+同载荷只保留一个任务", async () => {
    const { app, auth, db } = queueBackedSetup();
    const init = {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "幂等公司", idempotencyKey: "job:idem-0001" }),
    };
    const first = await app.request("/jobs", init);
    const second = await app.request("/jobs", init);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    const firstBody = await first.json() as { jobId: string; deduplicated: boolean };
    const secondBody = await second.json() as { jobId: string; deduplicated: boolean };
    expect(secondBody).toEqual({ jobId: firstBody.jobId, deduplicated: true });
    expect(db.listJobs()).toHaveLength(1);
  });
  it("POST /jobs 同一幂等键+不同载荷稳定返回 409 且不留僵尸行", async () => {
    const { app, auth, db } = queueBackedSetup();
    const submit = (companyName: string) => app.request("/jobs", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ companyName, idempotencyKey: "job:idem-0002" }),
    });
    expect((await submit("原始公司")).status).toBe(201);
    const conflict = await submit("不同公司");
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(db.listJobs()).toHaveLength(1);
  });
  it("POST /jobs 拒绝不可审计的短幂等键", async () => {
    const { app, auth } = queueBackedSetup();
    const response = await app.request("/jobs", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "A", idempotencyKey: "short" }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_IDEMPOTENCY_KEY" });
  });
  it("GET 暴露安全投递状态，取消 queued 任务后成为明确终态", async () => {
    const { app, auth, queue } = queueBackedSetup();
    const created = await app.request("/jobs", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "可取消公司", idempotencyKey: "job:cancel-0001" }),
    });
    const { jobId } = await created.json() as { jobId: string };
    const before = await (await app.request(`/jobs/${jobId}`, { headers: auth })).json() as Record<string, any>;
    expect(before).toMatchObject({ status: "queued", queue: { state: "queued", attempts: 0, cancelable: true } });
    expect(before.queue).not.toHaveProperty("payload");
    expect(before.queue).not.toHaveProperty("idempotencyKey");
    expect(before.queue).not.toHaveProperty("leaseId");

    const cancelled = await app.request(`/jobs/${jobId}/cancel`, { method: "POST", headers: auth });
    expect(cancelled.status).toBe(200);
    expect(await cancelled.json()).toMatchObject({ job: { id: jobId, status: "cancelled", queue: { state: "cancelled", cancelable: false } } });
    expect(queue.get(jobId)?.state).toBe("cancelled");
    expect((await app.request(`/jobs/${jobId}/cancel`, { method: "POST", headers: auth })).status).toBe(409);
  });
  it("Portal actor 只能读取和取消自己的任务，Admin 可审计查看全部", async () => {
    const { app, auth, db } = queueBackedSetup();
    const actorA = { ...auth, "x-osborn-actor-id": "actor-a", "x-osborn-actor-role": "owner" };
    const actorB = { ...auth, "x-osborn-actor-id": "actor-b", "x-osborn-actor-role": "owner" };
    const admin = { ...auth, "x-osborn-actor-id": "admin-a", "x-osborn-actor-role": "admin" };
    const submit = (headers: Record<string, string>, companyName: string) => app.request("/jobs", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ companyName, idempotencyKey: "same-client-key" }),
    });
    const first = await submit(actorA, "A 的任务");
    const second = await submit(actorB, "B 的任务");
    const legacyJob = db.createJob("迁移前无归属任务");
    expect(first.status).toBe(201);
    expect(second.status).toBe(201); // 同一个客户端键按 owner 命名空间隔离
    const { jobId: actorAJob } = await first.json() as { jobId: string };
    expect(db.listJobs()).toHaveLength(3);

    expect((await (await app.request("/jobs", { headers: actorB })).json()).jobs).toHaveLength(1);
    expect((await app.request(`/jobs/${actorAJob}`, { headers: actorB })).status).toBe(404);
    expect((await app.request(`/jobs/${actorAJob}/cancel`, { method: "POST", headers: actorB })).status).toBe(404);
    expect((await app.request(`/jobs/${legacyJob.id}`, { headers: actorA })).status).toBe(404);
    expect((await (await app.request("/jobs", { headers: admin })).json()).jobs).toHaveLength(3);
  });
  it("POST /jobs 非法 body → 400", async () => {
    const { app, auth } = setup();
    const bad = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ companyName: "  " }) });
    expect(bad.status).toBe(400);
  });
  it("GET /jobs 列表 + GET /jobs/:id 详情", async () => {
    const { app, auth, db } = setup();
    const job = db.createJob("A");
    const list = await (await app.request("/jobs", { headers: auth })).json();
    expect(list.jobs[0].id).toBe(job.id);
    const detail = await (await app.request(`/jobs/${job.id}`, { headers: auth })).json();
    expect(detail.company).toBe("A");
    expect((await app.request("/jobs/nope", { headers: auth })).status).toBe(404);
  });
  it("非 UUID 任务 ID 在访问存储前统一返回 404", async () => {
    const db = new Db(":memory:");
    const guardedDb = new Proxy(db, {
      get(target, property, receiver) {
        if (property === "getJob") return () => { throw new Error("storage must not be queried"); };
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const app = createApp({ db: guardedDb, apiKey: "secret" });
    const auth = { Authorization: "Bearer secret" };

    expect((await app.request("/jobs/not-a-uuid", { headers: auth })).status).toBe(404);
    expect((await app.request("/jobs/not-a-uuid/cancel", { method: "POST", headers: auth })).status).toBe(404);
    expect((await app.request("/jobs/not-a-uuid/report", { headers: auth })).status).toBe(404);
  });
  it("报告：未完成 409，完成后 200 text/html", async () => {
    const { app, auth, db } = setup();
    const job = db.createJob("A");
    expect((await app.request(`/jobs/${job.id}/report`, { headers: auth })).status).toBe(409);
    db.updateJob(job.id, { status: "done" });
    db.saveReport(job.id, "<html>R</html>");
    const res = await app.request(`/jobs/${job.id}/report`, { headers: auth });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(await res.text()).toBe("<html>R</html>");
  });
  it("POST /jobs 受理 {taskType,input}", async () => {
    const { app, auth, db, enqueued } = setup();
    const res = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ taskType: "ma-scan", input: { keyword: "锂电池" } }) });
    expect(res.status).toBe(201);
    const { jobId } = await res.json();
    expect(db.getJob(jobId)!.task_type).toBe("ma-scan");
    expect(enqueued).toContain(jobId);
  });
  it("POST /jobs 旧 {companyName} 兼容为 diligence", async () => {
    const { app, auth, db } = setup();
    const res = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ companyName: "宁德时代" }) });
    const { jobId } = await res.json();
    expect(db.getJob(jobId)!.task_type).toBe("diligence");
  });
  it("POST /jobs 未知 taskType → 400", async () => {
    const { app, auth } = setup();
    const res = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ taskType: "bogus", input: {} }) });
    expect(res.status).toBe(400);
  });
  it("POST /jobs input 非法 → 400", async () => {
    const { app, auth } = setup();
    const res = await app.request("/jobs", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ taskType: "investor-tracking", input: { names: "" } }) });
    expect(res.status).toBe(400);
  });
  it("POST /pitch 无 bearer → 401", async () => {
    const { app } = setup();
    expect((await app.request("/pitch", { method: "POST" })).status).toBe(401);
  });
  it("POST /search 无 bearer → 401", async () => {
    const { app } = setup();
    expect((await app.request("/search", { method: "POST" })).status).toBe(401);
  });
  it("POST /search 错误 bearer → 401", async () => {
    const { app } = setup();
    const res = await app.request("/search", { method: "POST", headers: { Authorization: "Bearer wrong" } });
    expect(res.status).toBe(401);
  });
  it("POST /search 带 bearer → 200(未配置 search 返回空结果)", async () => {
    const { app, auth } = setup();
    const res = await app.request("/search", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ query: "x" }) });
    expect(res.status).toBe(200);
    expect((await res.json()).results).toEqual([]);
  });
  it("POST /fresh-data 无 bearer → 401", async () => {
    const { app } = setup();
    expect((await app.request("/fresh-data", { method: "POST" })).status).toBe(401);
  });
  it("POST /fresh-data 错误 bearer → 401", async () => {
    const { app } = setup();
    const res = await app.request("/fresh-data", { method: "POST", headers: { Authorization: "Bearer wrong" } });
    expect(res.status).toBe(401);
  });
  it("POST /fresh-data 未配置 search → 持久化并返回明确降级", async () => {
    const { app, auth, db } = setup();
    const res = await app.request("/fresh-data", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ entity: "x" }) });
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out).toMatchObject({ status: "degraded", degradationReason: "SEARCH_NOT_CONFIGURED", facts: [] });
    expect(out.provenanceId).toBeTruthy();
    expect(db.listFreshDataRuns("x")).toHaveLength(1);
  });
  it("POST /fresh-data 搜索失败 → 原始错误不出 HTTP/DB，稳定降级状态落库", async () => {
    const search = { name: "bad", async search() { throw new Error("provider-secret-never-leak"); } };
    const { app, auth, db } = setup({ search });
    const res = await app.request("/fresh-data", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ entity: "x", fields: ["最新财报"] }) });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("never-leak");
    expect(JSON.parse(text)).toMatchObject({ status: "degraded", degradationReason: "SEARCH_FAILED" });
    expect(JSON.stringify(db.listFreshDataRuns("x"))).not.toContain("never-leak");
  });
  it("POST /fresh-data 证据无法落库 → 503 fail-closed，不返回未留痕结果", async () => {
    const { app, auth, db } = setup();
    db.saveFreshDataRun = () => { throw new Error("disk-secret-never-leak"); };
    const res = await app.request("/fresh-data", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ entity: "x" }) });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain("never-leak");
    expect(JSON.parse(text)).toMatchObject({ code: "PROVENANCE_PERSIST_FAILED" });
  });
  it("除 /health 外所有已注册路由缺 bearer 一律 401(fail-closed 合约)", async () => {
    const { app } = setup();
    const cases: Array<[string, string]> = [
      ["GET", "/jobs"],
      ["POST", "/jobs"],
      ["GET", "/jobs/some-id"],
      ["GET", "/jobs/some-id/report"],
      ["POST", "/pitch"],
      ["POST", "/review-analyzer"],
      ["POST", "/dcf"],
      ["POST", "/dcf/recompute"],
      ["POST", "/search"],
      ["POST", "/fresh-data"],
    ];
    for (const [method, path] of cases) {
      const res = await app.request(path, { method });
      expect(res.status, `${method} ${path} 应 401`).toBe(401);
    }
  });
  it("POST /pitch 未配置 primary → 503", async () => {
    const { app, auth } = setup();
    const res = await app.request("/pitch", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ material: "x" }) });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("pitch 未配置");
  });
  it("POST /pitch 生成 deck JSON", async () => {
    const deckJson = JSON.stringify({ title: "T", subtitle: "S", slides: [{ title: "封面", bullets: ["a"] }] });
    const { app, auth } = setup({ primary: new MockLlm([{ match: "项目资料", reply: deckJson }]) });
    const res = await app.request("/pitch", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ material: "做新能源" }) });
    expect(res.status).toBe(200);
    const deck = await res.json();
    expect(deck.title).toBe("T");
    expect(deck.slides[0].title).toBe("封面");
  });
  it("POST /pitch 缺 material 且无调整 → 400", async () => {
    const { app, auth } = setup({ primary: new MockLlm() });
    const res = await app.request("/pitch", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({}) });
    expect(res.status).toBe(400);
  });
  it("POST /review-analyzer 未配置 primary → 503", async () => {
    const { app, auth } = setup();
    const res = await app.request("/review-analyzer", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ reviews: [{ text: "很好用" }, { text: "包装破损" }] }) });
    expect(res.status).toBe(503);
  });
  it("POST /review-analyzer 拒绝非法评论输入", async () => {
    const { app, auth } = setup({ primary: new MockLlm() });
    const res = await app.request("/review-analyzer", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ reviews: [{ text: "only one" }] }) });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "INVALID_REVIEW_INPUT" });
  });
  it("POST /review-analyzer 返回归一化洞察且隐藏 provider 错误", async () => {
    const good = JSON.stringify({ executiveSummary: "整体偏正向", dominantSentiment: "positive", dimensions: [], themes: [], strengths: [], painPoints: [], personas: [], anomalies: [], actions: [] });
    const { app, auth } = setup({ primary: new MockLlm([{ match: "22 个维度", reply: good }]) });
    const input = { reviews: [{ text: "续航非常稳定", rating: 5 }, { text: "包装到货破损", rating: 2 }] };
    const res = await app.request("/review-analyzer", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify(input) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ metrics: { totalReviews: 2 }, dimensions: expect.any(Array) });

    const broken = setup({ primary: new MockLlm([{ match: "22 个维度", reply: "provider-secret-never-leak" }]) });
    const failed = await broken.app.request("/review-analyzer", { method: "POST", headers: { ...broken.auth, "Content-Type": "application/json" }, body: JSON.stringify(input) });
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("provider-secret-never-leak");
  });
  it("POST /dcf 无 bearer → 401", async () => {
    const { app } = setup();
    expect((await app.request("/dcf", { method: "POST" })).status).toBe(401);
  });
  it("POST /dcf 未配置 primary → 503", async () => {
    const { app, auth } = setup();
    const res = await app.request("/dcf", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ company: "贵州茅台" }) });
    expect(res.status).toBe(503);
  });
  it("POST /dcf 缺 company → 400", async () => {
    const { app, auth } = setup({ primary: new MockLlm() });
    const res = await app.request("/dcf", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({}) });
    expect(res.status).toBe(400);
  });
  it("POST /dcf 返回 §A JSON + html", async () => {
    const dcfJson = JSON.stringify({ revenueLines: [{ name: "白酒", baseRevenue: 1200, cagr: 0.1 }], grossMarginPct: 0.9, wacc: 0.09, terminalG: 0.03, sharesDiluted: 12, currency: "CNY", currencyUnit: "亿" });
    const { app, auth, db } = setup({ primary: new MockLlm([{ match: "DCF", reply: dcfJson }]) });
    const res = await app.request("/dcf", { method: "POST", headers: { ...auth, "Content-Type": "application/json", "x-osborn-actor-id": "owner-a", "x-osborn-actor-role": "owner" }, body: JSON.stringify({ company: "贵州茅台" }) });
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out.company).toBe("贵州茅台");
    expect(out.valuation.fcff.perShare).toBeTypeOf("number");
    expect(out.valuation.rangePerShare.min).toBeLessThanOrEqual(out.valuation.rangePerShare.max);
    expect(out.decomposition.revenueLines[0].name).toBe("白酒");
    expect(typeof out.html).toBe("string");
    expect(out.html).toContain("DCF 估值报告");
    expect(out.freshData).toMatchObject({ status: "degraded", degradationReason: "SEARCH_NOT_CONFIGURED" });
    expect(out.freshData.provenanceId).toBeTruthy();
    expect(db.listFreshDataRuns("贵州茅台")[0]).toMatchObject({ id: out.freshData.provenanceId, owner_id: "owner-a" });
  });
  it("POST /dcf 证据无法落库 → 503，绝不返回无证据估值", async () => {
    const { app, auth, db } = setup({ primary: new MockLlm([{ match: "DCF", reply: "{}" }]) });
    db.saveFreshDataRun = () => { throw new Error("disk-secret-never-leak"); };
    const res = await app.request("/dcf", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ company: "A" }) });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain("never-leak");
    expect(JSON.parse(text)).toMatchObject({ code: "PROVENANCE_PERSIST_FAILED" });
  });
  it("GET /jobs?taskType= 过滤", async () => {
    const { app, auth, db } = setup();
    db.createJob("公司X");
    db.createResearchJob("ma-scan", "并购 · 锂电", JSON.stringify({ keyword: "锂电" }));
    const all = await (await app.request("/jobs", { headers: auth })).json();
    const ma = await (await app.request("/jobs?taskType=ma-scan", { headers: auth })).json();
    expect(all.jobs.length).toBe(2);
    expect(ma.jobs.length).toBe(1);
  });
});

// RM-3A / codex review round 2 的 P1：`POST /jobs` 的两次写必须原子。
// 旧顺序是「先提交 jobs 行，再独立地 enqueue」——中间任何失败（SQLITE_BUSY、
// 磁盘错误、入队冲突）都会留下一个既不可认领、也到不了终态的僵尸任务，
// 而对账只在启动时跑，服务不重启它就一直卡着。
describe("RM-3A：POST /jobs 的业务行与队列行同生共死", () => {
  it("入队抛错时不留下任何 jobs 行（整笔回滚，返回 5xx）", async () => {
    const { Db } = await import("../src/db");
    const db = new Db(":memory:");
    const app = createApp({
      db,
      enqueue: () => { throw new Error("enqueue exploded"); },
      apiKey: "secret",
    });
    const res = await app.request("/jobs", {
      method: "POST",
      headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "Atomicity Co" }),
    });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(db.listJobs()).toEqual([]);          // 关键：没有僵尸行留下
    expect(db.listUnfinishedJobs()).toEqual([]);
  });

  it("入队成功时 jobs 行照常创建并返回 201", async () => {
    const { Db } = await import("../src/db");
    const db = new Db(":memory:");
    const enqueued: string[] = [];
    const app = createApp({ db, enqueue: (id) => { enqueued.push(id); }, apiKey: "secret" });
    const res = await app.request("/jobs", {
      method: "POST",
      headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "Atomicity Co" }),
    });
    expect(res.status).toBe(201);
    const { jobId } = (await res.json()) as { jobId: string };
    expect(enqueued).toEqual([jobId]);
    expect(db.getJob(jobId)!.company).toBe("Atomicity Co");
  });
});
