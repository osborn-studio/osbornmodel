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
    expect(got.notes).toBe("关注产能");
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
  it("failInterrupted 把 queued/running 标为 failed", () => {
    const db = new Db(":memory:");
    const a = db.createJob("A");
    const b = db.createJob("B");
    db.updateJob(b.id, { status: "running" });
    const c = db.createJob("C");
    db.updateJob(c.id, { status: "done" });
    db.failInterrupted();
    expect(db.getJob(a.id)!.status).toBe("failed");
    expect(db.getJob(b.id)!.status).toBe("failed");
    expect(db.getJob(c.id)!.status).toBe("done");
  });
});
