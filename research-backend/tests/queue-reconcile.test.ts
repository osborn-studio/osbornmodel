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
// 对账策略（刻意有界）：
//   * 队列里已有条目 → 队列是权威，不碰（哪怕它已经 done/dead/cancelled）；
//   * 无条目且在恢复窗口内 → 收编进队列，继续跑；
//   * 无条目且已超出恢复窗口（或时间戳不可解析）→ 判失败并写明原因。
//     不这么做的话，一次部署会把半年前的僵尸任务全部复活、真的去烧 LLM 额度。
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import type { QueueAdapter } from "../src/queue/port";
import { createSqliteQueue } from "../src/queue/sqlite-queue";
import { OUT_OF_WINDOW_ERROR, reconcileOrphanJobs } from "../src/queue/reconcile";

const DAY = 86_400_000;

function setup(): { db: Db; q: QueueAdapter; now: number } {
  const db = new Db(":memory:");
  const now = Date.now();
  return { db, q: createSqliteQueue(db), now };
}

describe("RM-3A 孤儿任务对账", () => {
  it("窗口内的孤儿 queued 任务被收编进队列（可认领，且不失败）", () => {
    const { db, q, now } = setup();
    const job = db.createResearchJob("diligence", "孤儿公司", JSON.stringify({ company: "孤儿公司" }));
    expect(q.get(job.id)).toBeUndefined();

    const r = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });

    expect(r.adopted).toEqual([job.id]);
    expect(r.expired).toEqual([]);
    const entry = q.get(job.id)!;
    expect(entry.state).toBe("queued");
    expect(entry.payload).toBe(JSON.stringify({ company: "孤儿公司" }));
    expect(db.getJob(job.id)!.status).toBe("queued");
    expect(q.claim("w", 10_000)?.jobId).toBe(job.id);   // 真的可认领了
  });

  it("窗口内的孤儿 running 任务被收编，并把业务状态改回 queued（不留假的『研究中』）", () => {
    const { db, q, now } = setup();
    const job = db.createJob("中断公司");
    db.updateJob(job.id, { status: "running", stage: "research", progress: 2 });

    const r = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });

    expect(r.adopted).toEqual([job.id]);
    expect(db.getJob(job.id)!.status).toBe("queued");
    expect(db.getJob(job.id)!.error).toBeNull();
    expect(q.get(job.id)?.state).toBe("queued");
  });

  it("超出恢复窗口的孤儿被判失败并写明原因（绝不复活半年前的僵尸去烧额度）", () => {
    const { db, q, now } = setup();
    const job = db.createJob("远古公司");
    db.raw.prepare("UPDATE jobs SET created_at = ? WHERE id = ?")
      .run(new Date(now - 180 * DAY).toISOString(), job.id);

    const r = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });

    expect(r.expired).toEqual([job.id]);
    expect(r.adopted).toEqual([]);
    expect(db.getJob(job.id)!.status).toBe("failed");
    expect(db.getJob(job.id)!.error).toBe(OUT_OF_WINDOW_ERROR);
    expect(q.get(job.id)).toBeUndefined();             // 没有被塞进队列
    expect(q.claim("w", 10_000)).toBeUndefined();
  });

  it("created_at 不可解析时按超窗处理（未知年龄绝不复活）", () => {
    const { db, q, now } = setup();
    const job = db.createJob("坏时间戳");
    db.raw.prepare("UPDATE jobs SET created_at = ? WHERE id = ?").run("not-a-timestamp", job.id);

    const r = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });

    expect(r.expired).toEqual([job.id]);
    expect(db.getJob(job.id)!.status).toBe("failed");
  });

  it("队列里已有条目的任务一律不碰 —— 队列是权威（含它已经进终态的情况）", () => {
    const { db, q, now } = setup();
    const running = db.createJob("在跑");
    q.enqueue({ jobId: running.id, payload: "{}" });
    const lease = q.claim("w", 60_000)!;
    db.updateJob(running.id, { status: "running" });

    // 一个业务行还是 queued、但队列条目已经 done 的情况（提交与业务写之间的窗口）
    const doneInQueue = db.createJob("队列已完成");
    q.enqueue({ jobId: doneInQueue.id, payload: "{}" });
    const l2 = q.claim("w", 60_000)!;
    q.complete(l2.leaseId);

    const r = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });

    expect(r.adopted).toEqual([]);
    expect(r.expired).toEqual([]);
    expect(q.get(running.id)?.leaseId).toBe(lease.leaseId);   // 租约没被踩
    expect(q.get(running.id)?.state).toBe("leased");
    expect(q.get(doneInQueue.id)?.state).toBe("done");
    expect(db.getJob(running.id)!.status).toBe("running");
  });

  it("done / failed 的业务行不是对账对象", () => {
    const { db, q, now } = setup();
    const done = db.createJob("已完成");
    db.updateJob(done.id, { status: "done" });
    const failed = db.createJob("已失败");
    db.updateJob(failed.id, { status: "failed", error: "原始错误" });

    const r = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });

    expect(r).toEqual({ adopted: [], expired: [] });
    expect(q.get(done.id)).toBeUndefined();
    expect(db.getJob(failed.id)!.error).toBe("原始错误");
  });

  it("对账是幂等的：连跑两次不会重复收编、也不会翻转任何状态", () => {
    const { db, q, now } = setup();
    const orphan = db.createJob("孤儿");
    const ancient = db.createJob("远古");
    db.raw.prepare("UPDATE jobs SET created_at = ? WHERE id = ?")
      .run(new Date(now - 180 * DAY).toISOString(), ancient.id);

    const first = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });
    const second = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });

    expect(first.adopted).toEqual([orphan.id]);
    expect(first.expired).toEqual([ancient.id]);
    expect(second).toEqual({ adopted: [], expired: [] });
    expect(q.get(orphan.id)?.attempts).toBe(0);
    expect(db.getJob(ancient.id)!.status).toBe("failed");
  });

  it("超过 50 条未完成任务也全部对账（listJobs 的默认 limit 不得悄悄截断）", () => {
    const { db, q, now } = setup();
    const ids = Array.from({ length: 60 }, (_, i) => db.createJob(`批量 ${i}`).id);
    const r = reconcileOrphanJobs(db, q, { now, maxAgeMs: DAY });
    expect(r.adopted.sort()).toEqual([...ids].sort());
  });
});
