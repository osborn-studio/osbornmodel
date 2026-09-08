import { describe, expect, it, vi } from "vitest";
import { Db } from "../src/db";
import { runJob } from "../src/pipeline/run";
import { MockLlm } from "../src/providers/mock";

function deps(db: Db) {
  return { db, primary: new MockLlm(), verifier: new MockLlm(), search: undefined, jobTimeoutMs: 60_000 };
}

describe("runJob 多任务", () => {
  it('ordinary tasks ignore the separately enabled finance provider pair', async () => {
    const db = new Db(':memory:');
    const job = db.createResearchJob('ma-scan', '并购 · 锂电', JSON.stringify({ keyword: '锂电' }));
    const financeProvider = { name: 'finance-must-not-run', generate: vi.fn(async () => { throw Error('Wrong provider route'); }) };
    await runJob(job.id, { ...deps(db), financeResearch: { primary: financeProvider, verifier: financeProvider } });
    expect(db.getJob(job.id)?.status).toBe('done');
    expect(financeProvider.generate).not.toHaveBeenCalled();
  });
  it("investor-tracking 跑到 done，units=对象数", async () => {
    const db = new Db(":memory:");
    const job = db.createResearchJob("investor-tracking", "投资人动向 · 2", JSON.stringify({ names: ["红杉", "高瓴"], period: "近一个月" }));
    await runJob(job.id, deps(db));
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    expect(db.listSections(job.id)).toHaveLength(2);
    expect(db.getReport(job.id)).toContain("投资人");
  });
  it("ma-scan 跑到 done，2 段", async () => {
    const db = new Db(":memory:");
    const job = db.createResearchJob("ma-scan", "并购 · 锂电", JSON.stringify({ keyword: "锂电" }));
    await runJob(job.id, deps(db));
    expect(db.getJob(job.id)!.status).toBe("done");
    expect(db.listSections(job.id)).toHaveLength(2);
  });
  it("pe-portfolio 跑到 done，3 段", async () => {
    const db = new Db(":memory:");
    const job = db.createResearchJob("pe-portfolio", "PE · 高瓴", JSON.stringify({ fund: "高瓴" }));
    await runJob(job.id, deps(db));
    expect(db.getJob(job.id)!.status).toBe("done");
    expect(db.listSections(job.id)).toHaveLength(3);
  });
  it("diligence 经 registry 仍跑通（回归）", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("测试公司");
    await runJob(job.id, deps(db));
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    expect(db.listSections(job.id)).toHaveLength(7);
  });
  it("未知 task_type → failed", async () => {
    const db = new Db(":memory:");
    const job = db.createResearchJob("bogus", "x", "{}");
    await runJob(job.id, deps(db));
    expect(db.getJob(job.id)!.status).toBe("failed");
  });
  it("plan 阶段抛错 → failed", async () => {
    const db = new Db(":memory:");
    // diligence plan 需要实体确认；用会抛错的 primary
    const job = db.createJob("X");
    const badPrimary = new MockLlm([{ match: "确认公司主体", reply: "不是JSON" }]);
    await runJob(job.id, { db, primary: badPrimary, verifier: new MockLlm(), search: undefined, jobTimeoutMs: 60_000 });
    expect(db.getJob(job.id)!.status).toBe("failed");
  });
});
