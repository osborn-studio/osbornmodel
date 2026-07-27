// RM-3A / codex review round 1 的 P1：**孤儿任务**对账。
//
// 两个真实的漏洞口子：
//   1) POST /jobs 先写 jobs 行、再写 job_queue 行（两次写，不在一个事务里）。
//      两者之间进程被 kill -9 / SQLite 报错 / enqueue 抛冲突，就留下一个
//      status=queued 但队列里没有条目的 jobs 行。
//   2) 删掉 failInterrupted() 之后，历史遗留的 queued/running 行（RM-3A 之前
//      由那个方法收尾）再也没人管。
// 两种情况的结果都一样：任务既不可认领、也永远到不了终态 —— 用户看到的是
// 一个永远"排队中"的僵尸。旧实现至少还会把它判失败；新实现如果什么都不做，
// 就是**比旧实现更糟**。
//
// 对账策略（round 2 修订 —— codex 指出按 created_at 判失败只是换了名字的
// failInterrupted：一个正当的老任务在部署前丢了队列行就被永久判死）：
//   * 队列里已有条目 → 队列是权威，不碰（哪怕它已经 done/dead/cancelled）；
//   * 否则一律收编进队列。**对账永远不写 failed** —— 至少一次投递语义下，
//     重跑是安全的（章节/报告都是 upsert），而静默判死用户的任务不是。
//     烧额度的担忧由投递上限 + 死信兜住，不需要在这里再造一套时间窗判决。
//   * 单次收编条数有上限（maxAdopt），超出的**原样留着**、只告警，
//     下次启动继续推进 —— 有界、单调、不破坏任何东西。
// 另外：`POST /jobs` 现在把 jobs 行与 job_queue 行写在同一个事务里
// （见 routes.ts / storage 端口的 transaction），所以运行期已经不再产生孤儿；
// 对账剩下的职责是接住 RM-3A 之前留下的历史行。
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import type { QueueAdapter } from "../src/queue/port";
import { createSqliteQueue } from "../src/queue/sqlite-queue";
import { reconcileOrphanJobs } from "../src/queue/reconcile";

function setup(): { db: Db; q: QueueAdapter } {
  const db = new Db(":memory:");
  return { db, q: createSqliteQueue(db) };
}

describe("RM-3A 孤儿任务对账", () => {
  it("孤儿 queued 任务被收编进队列（可认领，且绝不判失败）", () => {
    const { db, q } = setup();
    const job = db.createResearchJob("diligence", "孤儿公司", JSON.stringify({ company: "孤儿公司" }));
    expect(q.get(job.id)).toBeUndefined();

    const r = reconcileOrphanJobs(db, q);

    expect(r.adopted).toEqual([job.id]);
    expect(r.skipped).toBe(0);
    const entry = q.get(job.id)!;
    expect(entry.state).toBe("queued");
    expect(entry.payload).toBe(JSON.stringify({ company: "孤儿公司" }));
    expect(db.getJob(job.id)!.status).toBe("queued");
    expect(q.claim("w", 10_000)?.jobId).toBe(job.id);   // 真的可认领了
  });

  it("孤儿 running 任务被收编，并把业务状态改回 queued（不留假的『研究中』）", () => {
    const { db, q } = setup();
    const job = db.createJob("中断公司");
    db.updateJob(job.id, { status: "running", stage: "research", progress: 2 });

    const r = reconcileOrphanJobs(db, q);

    expect(r.adopted).toEqual([job.id]);
    expect(db.getJob(job.id)!.status).toBe("queued");
    expect(db.getJob(job.id)!.error).toBeNull();
    expect(q.get(job.id)?.state).toBe("queued");
  });

  it("**任何**孤儿都不会被判失败 —— 半年前的老任务照样收编，而不是被静默判死", () => {
    const { db, q } = setup();
    const job = db.createJob("远古公司");
    db.raw.prepare("UPDATE jobs SET created_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 180 * 86_400_000).toISOString(), job.id);

    const r = reconcileOrphanJobs(db, q);

    expect(r.adopted).toEqual([job.id]);
    expect(db.getJob(job.id)!.status).toBe("queued");
    expect(db.getJob(job.id)!.error).toBeNull();
    // 烧额度由投递上限 + 死信兜住，不靠对账做时间窗判决
    expect(q.get(job.id)!.maxAttempts).toBeGreaterThan(0);
  });

  it("created_at 不可解析也照常收编（对账不依赖时间戳）", () => {
    const { db, q } = setup();
    const job = db.createJob("坏时间戳");
    db.raw.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run("not-a-timestamp", job.id);

    expect(reconcileOrphanJobs(db, q).adopted).toEqual([job.id]);
    expect(db.getJob(job.id)!.status).toBe("queued");
  });

  it("队列里已有条目的任务一律不碰 —— 队列是权威（含它已经进终态的情况）", () => {
    const { db, q } = setup();
    const running = db.createJob("在跑");
    q.enqueue({ jobId: running.id, payload: "{}" });
    const lease = q.claim("w", 60_000)!;
    db.updateJob(running.id, { status: "running" });

    // 业务行还是 queued、但队列条目已经 done（提交与业务写之间的窗口）
    const doneInQueue = db.createJob("队列已完成");
    q.enqueue({ jobId: doneInQueue.id, payload: "{}" });
    const l2 = q.claim("w", 60_000)!;
    q.complete(l2.leaseId);

    const r = reconcileOrphanJobs(db, q);

    expect(r.adopted).toEqual([]);
    expect(q.get(running.id)?.leaseId).toBe(lease.leaseId);   // 租约没被踩
    expect(q.get(running.id)?.state).toBe("leased");
    expect(q.get(doneInQueue.id)?.state).toBe("done");
    expect(db.getJob(running.id)!.status).toBe("running");
  });

  it("done / failed 的业务行不是对账对象", () => {
    const { db, q } = setup();
    const done = db.createJob("已完成");
    db.updateJob(done.id, { status: "done" });
    const failed = db.createJob("已失败");
    db.updateJob(failed.id, { status: "failed", error: "原始错误" });

    expect(reconcileOrphanJobs(db, q)).toEqual({ adopted: [], skipped: 0 });
    expect(q.get(done.id)).toBeUndefined();
    expect(db.getJob(failed.id)!.error).toBe("原始错误");
  });

  it("对账是幂等的：连跑两次不会重复收编、也不会翻转任何状态", () => {
    const { db, q } = setup();
    const orphan = db.createJob("孤儿");

    const first = reconcileOrphanJobs(db, q);
    const second = reconcileOrphanJobs(db, q);

    expect(first.adopted).toEqual([orphan.id]);
    expect(second).toEqual({ adopted: [], skipped: 0 });
    expect(q.get(orphan.id)?.attempts).toBe(0);
  });

  it("超过 50 条未完成任务也全部对账（listJobs 的默认 limit 不得悄悄截断）", () => {
    const { db, q } = setup();
    const ids = Array.from({ length: 60 }, (_, i) => db.createJob(`批量 ${i}`).id);
    expect(reconcileOrphanJobs(db, q).adopted.sort()).toEqual([...ids].sort());
  });

  it("单次收编有上限：超出的原样留着（不判失败、不丢），下次启动继续推进", () => {
    const { db, q } = setup();
    const ids = Array.from({ length: 10 }, (_, i) => db.createJob(`批量 ${i}`).id);

    const first = reconcileOrphanJobs(db, q, { maxAdopt: 4 });
    expect(first.adopted.length).toBe(4);
    expect(first.skipped).toBe(6);
    // 剩下的原封不动：既没被收编，也没被判失败。
    // 注意按"没被收编的那些"而不是 ids.slice(4) 取 —— 10 个任务在同一毫秒创建，
    // created_at 并列，收编顺序由 UUID 决定而不是创建顺序（按下标取会随机变红）。
    for (const id of ids.filter((x) => !first.adopted.includes(x))) {
      expect(q.get(id)).toBeUndefined();
      expect(db.getJob(id)!.status).toBe("queued");
      expect(db.getJob(id)!.error).toBeNull();
    }
    // 下次启动继续推进，直到全部收编（单调前进）
    const second = reconcileOrphanJobs(db, q, { maxAdopt: 4 });
    const third = reconcileOrphanJobs(db, q, { maxAdopt: 4 });
    expect([...first.adopted, ...second.adopted, ...third.adopted].sort()).toEqual([...ids].sort());
    expect(third.skipped).toBe(0);
  });

  it("对账是原子的：中途抛错则整批回滚，绝不留下「收编了一半」的状态", () => {
    const { db, q } = setup();
    const ids = Array.from({ length: 5 }, (_, i) => db.createJob(`批量 ${i}`).id);

    let n = 0;
    // 显式委托（不能用 {...q}：class 实例展开拿不到原型方法）
    const explodingQueue: QueueAdapter = {
      enqueue: (i) => {
        if (++n === 3) throw new Error("boom in the middle");
        return q.enqueue(i);
      },
      get: (id) => q.get(id),
      claim: (o, l) => q.claim(o, l),
      heartbeat: (l, m) => q.heartbeat(l, m),
      holdsLease: (l) => q.holdsLease(l),
      complete: (l) => q.complete(l),
      fail: (l, e) => q.fail(l, e),
      cancel: (id) => q.cancel(id),
      recoverExpiredLeases: () => q.recoverExpiredLeases(),
      releaseOwned: (o) => q.releaseOwned(o),
      stats: () => q.stats(),
      purgeTerminal: (b) => q.purgeTerminal(b),
    };

    expect(() => reconcileOrphanJobs(db, explodingQueue)).toThrow(/boom in the middle/);

    // 前两条已经 enqueue 过，但事务回滚 → 一条都不该留下
    for (const id of ids) expect(q.get(id)).toBeUndefined();
    expect(q.stats().queued).toBe(0);
  });
});
