// RM-2 Task 2 characterization tests (plan §6 Step 1).
// These tests pin the CURRENT storage behavior BEFORE any refactor and must
// keep passing unchanged after the SQLite implementation moves behind the
// JobStorage port. Import stays on `../src/db` on purpose: db.ts is the
// compatibility export that survives RM-2.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Db } from "../src/db";

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe("storage contract: job create / fetch", () => {
  it("createJob 默认 diligence 任务：status=queued, progress=0, notes 存 input_json", () => {
    const db = new Db(":memory:");
    const job = db.createJob("宁德时代", "关注产能");
    expect(job.id).toBeTruthy();
    expect(job.task_type).toBe("diligence");
    expect(job.status).toBe("queued");
    expect(job.stage).toBeNull();
    expect(job.progress).toBe(0);
    expect(job.error).toBeNull();
    const got = db.getJob(job.id)!;
    expect(got).toEqual(job);
    expect(JSON.parse(got.input_json!)).toEqual({ company: "宁德时代", notes: "关注产能" });
  });

  it("createJob 无 notes：input_json 里 notes 缺省（JSON.stringify 丢弃 undefined）", () => {
    const db = new Db(":memory:");
    const job = db.createJob("比亚迪");
    expect(JSON.parse(db.getJob(job.id)!.input_json!)).toEqual({ company: "比亚迪" });
    expect(db.getJob(job.id)!.notes).toBeNull();
  });

  it("createResearchJob：task_type/title/input_json 原样落库，返回行与 getJob 一致", () => {
    const db = new Db(":memory:");
    const input = JSON.stringify({ names: ["A", "B"] });
    const job = db.createResearchJob("investor-tracking", "投资人动向 · 2 个对象", input);
    const got = db.getJob(job.id)!;
    expect(got.task_type).toBe("investor-tracking");
    expect(got.company).toBe("投资人动向 · 2 个对象");
    expect(got.input_json).toBe(input);
    expect(got.status).toBe("queued");
  });

  it("getJob 未知 id → undefined", () => {
    const db = new Db(":memory:");
    expect(db.getJob("no-such-id")).toBeUndefined();
  });
});

describe("storage contract: list jobs", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("listJobs 按 created_at 倒序（同刻按 id 倒序），支持 task_type 过滤与 limit", () => {
    const db = new Db(":memory:");
    vi.setSystemTime(new Date("2026-07-26T00:00:01Z"));
    const a = db.createJob("第一");
    vi.setSystemTime(new Date("2026-07-26T00:00:02Z"));
    const b = db.createResearchJob("ma-scan", "并购追踪 · 锂电", "{}");
    vi.setSystemTime(new Date("2026-07-26T00:00:03Z"));
    const c = db.createJob("第三");

    const all = db.listJobs();
    expect(all.map((j) => j.id)).toEqual([c.id, b.id, a.id]);

    const onlyDiligence = db.listJobs("diligence");
    expect(onlyDiligence.map((j) => j.id)).toEqual([c.id, a.id]);

    expect(db.listJobs(undefined, 2).map((j) => j.id)).toEqual([c.id, b.id]);
    expect(db.listJobs("ma-scan", 1).map((j) => j.id)).toEqual([b.id]);
    expect(db.listJobs("nonexistent")).toEqual([]);
  });
});

describe("storage contract: update job + timestamp/status behavior", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("时间戳为 ISO-8601 毫秒 UTC；创建时 created_at === updated_at", () => {
    const db = new Db(":memory:");
    vi.setSystemTime(new Date("2026-07-26T01:02:03.456Z"));
    const job = db.createJob("A");
    expect(job.created_at).toMatch(ISO_RE);
    expect(job.created_at).toBe("2026-07-26T01:02:03.456Z");
    expect(job.updated_at).toBe(job.created_at);
  });

  it("updateJob 只动 status/stage/progress/error + updated_at；created_at 不变；未知字段不可注入", () => {
    const db = new Db(":memory:");
    vi.setSystemTime(new Date("2026-07-26T01:00:00.000Z"));
    const job = db.createJob("A", "原始备注");
    vi.setSystemTime(new Date("2026-07-26T01:00:05.000Z"));
    db.updateJob(job.id, { status: "running", stage: "research", progress: 3 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("running");
    expect(got.stage).toBe("research");
    expect(got.progress).toBe(3);
    expect(got.error).toBeNull();
    expect(got.created_at).toBe("2026-07-26T01:00:00.000Z");
    expect(got.updated_at).toBe("2026-07-26T01:00:05.000Z");
    // 不在 patch 里的列保持原值
    expect(got.company).toBe("A");
    expect(JSON.parse(got.input_json!).notes).toBe("原始备注");
  });

  it("updateJob 部分 patch：未提供字段保留旧值（读-改-写语义）", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    db.updateJob(job.id, { status: "running", stage: "outline", progress: 2 });
    db.updateJob(job.id, { status: "failed", error: "boom" });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("failed");
    expect(got.error).toBe("boom");
    expect(got.stage).toBe("outline"); // 保留
    expect(got.progress).toBe(2); // 保留
  });

  it("updateJob 未知 id：静默 no-op，不抛错", () => {
    const db = new Db(":memory:");
    expect(() => db.updateJob("no-such-id", { status: "done" })).not.toThrow();
  });
});

describe("storage contract: sections in index order", () => {
  it("listSections 按 idx 升序返回，与写入顺序无关", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    const sec = (idx: number, title: string) => ({
      job_id: job.id, idx, title, draft_md: `d${idx}`,
      verify_status: null, verify_notes: null, citations_json: "[]",
    });
    db.saveSection(sec(2, "三"));
    db.saveSection(sec(0, "一"));
    db.saveSection(sec(1, "二"));
    expect(db.listSections(job.id).map((s) => [s.idx, s.title])).toEqual([
      [0, "一"], [1, "二"], [2, "三"],
    ]);
  });

  it("同 (job_id, idx) upsert 覆盖全部可变列", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    db.saveSection({ job_id: job.id, idx: 1, title: "行业", draft_md: "草稿", verify_status: null, verify_notes: null, citations_json: "[]" });
    db.saveSection({ job_id: job.id, idx: 1, title: "行业v2", draft_md: "草稿v2", verify_status: "verified", verify_notes: "ok", citations_json: '[{"n":1}]' });
    const rows = db.listSections(job.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "行业v2", draft_md: "草稿v2", verify_status: "verified",
      verify_notes: "ok", citations_json: '[{"n":1}]',
    });
  });

  it("sections 按 job 隔离", () => {
    const db = new Db(":memory:");
    const a = db.createJob("A");
    const b = db.createJob("B");
    db.saveSection({ job_id: a.id, idx: 0, title: "a0", draft_md: null, verify_status: null, verify_notes: null, citations_json: "[]" });
    expect(db.listSections(b.id)).toEqual([]);
  });
});

describe("storage contract: report save / fetch", () => {
  it("未保存 → undefined；保存后可读；重复保存覆盖（upsert）", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    expect(db.getReport(job.id)).toBeUndefined();
    db.saveReport(job.id, "<html>v1</html>");
    expect(db.getReport(job.id)).toBe("<html>v1</html>");
    db.saveReport(job.id, "<html>v2</html>");
    expect(db.getReport(job.id)).toBe("<html>v2</html>");
  });
});

describe("storage contract: startup queued/running handling (failInterrupted)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("queued 与 running 全部判 failed 并写入中断错误文案；done/failed 不受影响", () => {
    const db = new Db(":memory:");
    const queued = db.createJob("排队中");
    const running = db.createJob("运行中");
    db.updateJob(running.id, { status: "running", stage: "research", progress: 3 });
    const done = db.createJob("已完成");
    db.updateJob(done.id, { status: "done", progress: 100 });
    const failed = db.createJob("已失败");
    db.updateJob(failed.id, { status: "failed", error: "原始错误" });

    vi.setSystemTime(new Date("2026-07-26T09:00:00.000Z"));
    db.failInterrupted();

    for (const id of [queued.id, running.id]) {
      const got = db.getJob(id)!;
      expect(got.status).toBe("failed");
      expect(got.error).toBe("服务重启，任务中断，请重新提交");
      expect(got.updated_at).toBe("2026-07-26T09:00:00.000Z");
    }
    expect(db.getJob(done.id)!.status).toBe("done");
    expect(db.getJob(failed.id)!.error).toBe("原始错误");
    // running 的 stage/progress 不被 failInterrupted 清空（仅改 status/error/updated_at）
    expect(db.getJob(running.id)!.stage).toBe("research");
    expect(db.getJob(running.id)!.progress).toBe(3);
  });

  it("空库 failInterrupted 不抛错", () => {
    const db = new Db(":memory:");
    expect(() => db.failInterrupted()).not.toThrow();
  });
});
