import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { MockLlm } from "../src/providers/mock";
import { createApp } from "../src/routes";

function setup(opts?: { primary?: MockLlm }) {
  const db = new Db(":memory:");
  const enqueued: string[] = [];
  const app = createApp({ db, enqueue: (id) => enqueued.push(id), apiKey: "secret", primary: opts?.primary });
  const auth = { Authorization: "Bearer secret" };
  return { db, enqueued, app, auth };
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
  it("POST /fresh-data 带 bearer → 200(未配置 search 返回空 facts)", async () => {
    const { app, auth } = setup();
    const res = await app.request("/fresh-data", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ entity: "x" }) });
    expect(res.status).toBe(200);
    expect((await res.json()).facts).toEqual([]);
  });
  it("除 /health 外所有已注册路由缺 bearer 一律 401(fail-closed 合约)", async () => {
    const { app } = setup();
    const cases: Array<[string, string]> = [
      ["GET", "/jobs"],
      ["POST", "/jobs"],
      ["GET", "/jobs/some-id"],
      ["GET", "/jobs/some-id/report"],
      ["POST", "/pitch"],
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
    const { app, auth } = setup({ primary: new MockLlm([{ match: "DCF", reply: dcfJson }]) });
    const res = await app.request("/dcf", { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ company: "贵州茅台" }) });
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out.company).toBe("贵州茅台");
    expect(out.valuation.fcff.perShare).toBeTypeOf("number");
    expect(out.valuation.rangePerShare.min).toBeLessThanOrEqual(out.valuation.rangePerShare.max);
    expect(out.decomposition.revenueLines[0].name).toBe("白酒");
    expect(typeof out.html).toBe("string");
    expect(out.html).toContain("DCF 估值报告");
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
    const app = createApp({ db, enqueue: (id) => enqueued.push(id), apiKey: "secret" });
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
