// RM-3A / codex review round 2 的 P1：**数据库级** fencing，而不是只有协作式 abort。
//
// round 1 的修法是给任务体一个 AbortSignal，让它自觉停手。codex 指出这不够：
// AbortSignal 只是"协作式检查"，一个卡在 provider 调用里、或者心跳恰好抛异常的
// 僵尸 worker，仍然可能在被接管之后写进业务表，把新 owner 的结果盖掉。
//
// 真正的修法：业务写必须与"我是否仍持有租约"在**同一个事务**里判定。
// fencedStorage 把每个写方法包成 `transaction(() => { assert holdsLease; write })`，
// 于是租约已失的写在数据库层面就被拒绝（抛 LeaseLostError），根本落不了盘。
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { LeaseLostError, fencedStorage } from "../src/queue/fenced-storage";
import { createSqliteQueue } from "../src/queue/sqlite-queue";

// 注入时钟：接管必须是**确定**发生的。用真实时钟 + 1ms 租约会看运气
// （DB 时钟可能还没走到下一毫秒，接管就不会发生，测试于是在验证别的东西）。
function setup() {
  const db = new Db(":memory:");
  const clock = { t: 1_700_000_000_000 };
  const q = createSqliteQueue(db, { defaultMaxAttempts: 10, now: () => clock.t });
  const job = db.createJob("Fencing Co");
  q.enqueue({ jobId: job.id, payload: "{}" });
  return { db, q, jobId: job.id, clock };
}

/** 让 w1 的租约确定性地过期，然后由 w2 接管。 */
function takeover(q: ReturnType<typeof setup>["q"], clock: { t: number }) {
  const old = q.claim("w1", 1_000)!;
  clock.t += 1_001;
  const taken = q.claim("w2", 60_000)!;
  if (!taken || taken.leaseId === old.leaseId) throw new Error("接管没有真的发生");
  return { old, taken };
}

describe("RM-3A 数据库级 fencing：被接管之后的写一律落不了盘", () => {
  it("持有租约时，写照常成功", () => {
    const { db, q, jobId } = setup();
    const lease = q.claim("w1", 60_000)!;
    const fenced = fencedStorage(db, q, lease.leaseId);

    fenced.updateJob(jobId, { status: "running", stage: "research" });
    fenced.saveSection({
      job_id: jobId, idx: 0, title: "章节", draft_md: "正文",
      verify_status: "ok", verify_notes: null, citations_json: "[]",
    });
    fenced.saveReport(jobId, "<html>报告</html>");

    expect(db.getJob(jobId)!.status).toBe("running");
    expect(db.listSections(jobId).length).toBe(1);
    expect(db.getReport(jobId)).toBe("<html>报告</html>");
  });

  it("租约过期被真正接管之后，旧 worker 的每一种写都抛 LeaseLostError，新 owner 的数据毫发无损", () => {
    const { db, q, jobId, clock } = setup();
    const { old, taken } = takeover(q, clock);
    const oldFenced = fencedStorage(db, q, old.leaseId);
    expect(taken.jobId).toBe(jobId);
    const newFenced = fencedStorage(db, q, taken.leaseId);
    newFenced.saveSection({
      job_id: jobId, idx: 0, title: "新 owner 的章节", draft_md: "新 owner 的正文",
      verify_status: "ok", verify_notes: null, citations_json: "[]",
    });
    newFenced.saveReport(jobId, "<html>新 owner 的报告</html>");
    newFenced.updateJob(jobId, { status: "running", stage: "report" });

    // 僵尸 worker 回来写 —— 三种写全部被数据库层拒绝
    expect(() => oldFenced.updateJob(jobId, { status: "done" })).toThrowError(LeaseLostError);
    expect(() => oldFenced.saveSection({
      job_id: jobId, idx: 0, title: "僵尸章节", draft_md: "僵尸正文",
      verify_status: "missing", verify_notes: null, citations_json: "[]",
    })).toThrowError(LeaseLostError);
    expect(() => oldFenced.saveReport(jobId, "<html>僵尸报告</html>")).toThrowError(LeaseLostError);

    // 新 owner 的数据一个字节没被动
    expect(db.getJob(jobId)!.status).toBe("running");
    expect(db.listSections(jobId)[0].title).toBe("新 owner 的章节");
    expect(db.getReport(jobId)).toBe("<html>新 owner 的报告</html>");
  });

  it("任务被取消之后，在途 worker 的写同样被拒绝", () => {
    const { db, q, jobId } = setup();
    const lease = q.claim("w1", 60_000)!;
    const fenced = fencedStorage(db, q, lease.leaseId);
    q.cancel(jobId);
    expect(() => fenced.saveReport(jobId, "<html>取消后不该有</html>")).toThrowError(LeaseLostError);
    expect(db.getReport(jobId)).toBeUndefined();
  });

  it("读一律放行（不需要租约）：getJob / listSections / getReport / listJobs", () => {
    const { db, q, jobId, clock } = setup();
    const { old } = takeover(q, clock);             // 接管，old 的租约作废
    const oldFenced = fencedStorage(db, q, old.leaseId);
    expect(oldFenced.getJob(jobId)!.id).toBe(jobId);
    expect(oldFenced.listSections(jobId)).toEqual([]);
    expect(oldFenced.getReport(jobId)).toBeUndefined();
    expect(oldFenced.listJobs().length).toBe(1);
    expect(oldFenced.listUnfinishedJobs().length).toBe(1);
    expect(oldFenced.health()).toEqual({ ok: true, backend: "sqlite" });
  });

  it("写被拒绝时整笔事务回滚 —— 不留半条记录", () => {
    const { db, q, jobId, clock } = setup();
    const { old } = takeover(q, clock);
    const oldFenced = fencedStorage(db, q, old.leaseId);
    const before = db.raw.prepare("SELECT count(*) c FROM sections").get() as { c: number };
    expect(() => oldFenced.saveSection({
      job_id: jobId, idx: 7, title: "半条", draft_md: "半条",
      verify_status: null, verify_notes: null, citations_json: "[]",
    })).toThrow();
    expect(db.raw.prepare("SELECT count(*) c FROM sections").get()).toEqual(before);
  });

  it("createResearchJob / createJob 也被 fence（僵尸不得凭空造任务）", () => {
    const { db, q, clock } = setup();
    const { old } = takeover(q, clock);
    const oldFenced = fencedStorage(db, q, old.leaseId);
    const before = db.listJobs().length;
    expect(() => oldFenced.createJob("僵尸造的任务")).toThrowError(LeaseLostError);
    expect(db.listJobs().length).toBe(before);
  });
});
