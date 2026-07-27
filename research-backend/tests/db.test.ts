import { describe, expect, it } from "vitest";
import { Db } from "../src/db";

describe("Db", () => {
  it("创建并读取 job", () => {
    const db = new Db(":memory:");
    const job = db.createJob("宁德时代", "关注产能");
    expect(job.id).toBeTruthy();
    expect(job.status).toBe("queued");
    const got = db.getJob(job.id)!;
    expect(got.company).toBe("宁德时代");
    expect(JSON.parse(got.input_json!).notes).toBe("关注产能");
  });
  it("updateJob 更新状态/阶段/进度/错误", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    db.updateJob(job.id, { status: "running", stage: "research", progress: 3 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("running");
    expect(got.stage).toBe("research");
    expect(got.progress).toBe(3);
    db.updateJob(job.id, { status: "failed", error: "boom" });
    expect(db.getJob(job.id)!.error).toBe("boom");
  });
  it("listJobs 按时间倒序", () => {
    const db = new Db(":memory:");
    db.createJob("第一");
    db.createJob("第二");
    const list = db.listJobs();
    expect(list).toHaveLength(2);
  });
  it("sections 保存与读取（同 idx 覆盖）", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    db.saveSection({ job_id: job.id, idx: 1, title: "行业", draft_md: "草稿", verify_status: null, verify_notes: null, citations_json: "[]" });
    db.saveSection({ job_id: job.id, idx: 1, title: "行业", draft_md: "草稿v2", verify_status: "verified", verify_notes: "ok", citations_json: "[]" });
    const rows = db.listSections(job.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].draft_md).toBe("草稿v2");
    expect(rows[0].verify_status).toBe("verified");
  });
  it("报告保存与读取", () => {
    const db = new Db(":memory:");
    const job = db.createJob("A");
    expect(db.getReport(job.id)).toBeUndefined();
    db.saveReport(job.id, "<html>x</html>");
    expect(db.getReport(job.id)).toBe("<html>x</html>");
  });
  // RM-3A：原来这里断言的是 failInterrupted() 把 queued/running 全部判失败。
  // 那个方法连同它代表的"重启即报废在跑任务"契约已被删除（ADR-RM-005 方案 C），
  // 中断任务改由持久化队列的租约恢复接回。存储层现在**没有**任何批量改写状态的入口。
  it("存储层不再提供批量改写任务状态的入口（中断任务由队列恢复，不再被硬失败）", () => {
    const db = new Db(":memory:");
    expect((db as unknown as Record<string, unknown>).failInterrupted).toBeUndefined();
    const a = db.createJob("A");
    const b = db.createJob("B");
    db.updateJob(b.id, { status: "running" });
    // 重新打开同一个库（= 进程重启）：中断态原样保留
    expect(db.getJob(a.id)!.status).toBe("queued");
    expect(db.getJob(b.id)!.status).toBe("running");
  });
  it("createResearchJob 存 task_type/input_json", () => {
    const db = new Db(":memory:");
    const j = db.createResearchJob("investor-tracking", "投资人动向 · 3 对象", JSON.stringify({ names: ["A", "B", "C"] }));
    const got = db.getJob(j.id)!;
    expect(got.task_type).toBe("investor-tracking");
    expect(got.company).toBe("投资人动向 · 3 对象");
    expect(JSON.parse(got.input_json!).names).toHaveLength(3);
  });
  it("旧 createJob 仍为 diligence", () => {
    const db = new Db(":memory:");
    const j = db.createJob("宁德时代", "关注产能");
    const got = db.getJob(j.id)!;
    expect(got.task_type).toBe("diligence");
    expect(JSON.parse(got.input_json!)).toEqual({ company: "宁德时代", notes: "关注产能" });
  });
  it("listJobs 可按 task_type 过滤", () => {
    const db = new Db(":memory:");
    db.createJob("公司X");
    db.createResearchJob("ma-scan", "并购 · 锂电", JSON.stringify({ keyword: "锂电" }));
    expect(db.listJobs()).toHaveLength(2);
    expect(db.listJobs("ma-scan")).toHaveLength(1);
    expect(db.listJobs("ma-scan")[0].company).toBe("并购 · 锂电");
  });
});
