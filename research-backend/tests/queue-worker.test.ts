// RM-3A：worker 池（替代 src/queue.ts 的进程内 FIFO）。
// 池子只负责"认领 → 跑 → 提交/失败 → 心跳 → 排水"，一切持久语义都在 QueueAdapter 里。
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "../src/db";
import type { AsyncQueueAdapter, Lease, QueueAdapter } from "../src/queue/port";
import { createSqliteQueue } from "../src/queue/sqlite-queue";
import { QueueWorkerPool } from "../src/queue/worker";

let tmp: string;
let db: Db;
let q: QueueAdapter;
const pools: QueueWorkerPool[] = [];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "rm3a-worker-"));
  db = new Db(join(tmp, "research.db"));
  q = createSqliteQueue(db, { defaultMaxAttempts: 3, backoffBaseMs: 10, backoffMaxMs: 40 });
});

afterEach(async () => {
  for (const p of pools) await p.drain(50).catch(() => {});
  pools.length = 0;
  rmSync(tmp, { recursive: true, force: true });
});

function makePool(
  run: (l: Lease, s: AbortSignal) => Promise<{ status: "done" } | { status: "failed"; error: string }>,
  over: Partial<ConstructorParameters<typeof QueueWorkerPool>[0]> = {},
): QueueWorkerPool {
  const p = new QueueWorkerPool({
    queue: q, owner: "pool", concurrency: 1, leaseMs: 2_000, heartbeatMs: 200, pollMs: 20, run, ...over,
  });
  pools.push(p);
  return p;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred: () => boolean, ms: number, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (pred()) return;
    await sleep(10);
  }
  throw new Error(`timed out waiting for: ${what}`);
}

describe("QueueWorkerPool", () => {
  it("把成功的任务提交为 done", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const seen: string[] = [];
    makePool(async (l) => { seen.push(l.jobId); return { status: "done" }; }).start();
    await waitFor(() => q.get("j1")?.state === "done", 5_000, "j1 done");
    expect(seen).toEqual(["j1"]);
  });

  it("失败的任务按退避重投，超过上限进死信，并把最后一次错误留在条目上", async () => {
    q.enqueue({ jobId: "j1", payload: "p", maxAttempts: 2 });
    let n = 0;
    const dead: string[] = [];
    makePool(async () => { n++; return { status: "failed", error: `boom-${n}` }; }, {
      onDeadLetter: (l) => dead.push(l.jobId),
    }).start();
    await waitFor(() => q.get("j1")?.state === "dead", 5_000, "j1 dead-letter");
    expect(n).toBe(2);
    expect(q.get("j1")?.lastError).toBe("boom-2");
    expect(dead).toEqual(["j1"]);
  });

  it("run 抛异常等同于失败（不吞、不卡住池子）", async () => {
    q.enqueue({ jobId: "bad", payload: "p", maxAttempts: 1 });
    q.enqueue({ jobId: "good", payload: "p" });
    makePool(async (l) => {
      if (l.jobId === "bad") throw new Error("thrown!");
      return { status: "done" };
    }).start();
    await waitFor(() => q.get("good")?.state === "done", 5_000, "good done");
    expect(q.get("bad")?.state).toBe("dead");
    expect(q.get("bad")?.lastError).toContain("thrown!");
  });

  it("并发上限：concurrency=2 时最多两个任务同时在跑", async () => {
    for (const id of ["a", "b", "c"]) q.enqueue({ jobId: id, payload: "p" });
    let inFlight = 0;
    let peak = 0;
    const release: Record<string, () => void> = {};
    makePool(async (l) => {
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise<void>((r) => { release[l.jobId] = r; });
      inFlight--;
      return { status: "done" };
    }, { concurrency: 2 }).start();

    await waitFor(() => Object.keys(release).length === 2, 5_000, "两个任务同时在跑");
    await sleep(100);
    expect(Object.keys(release).sort()).toEqual(["a", "b"]); // 第三个还没开跑
    release.a();
    release.b();
    await waitFor(() => release.c !== undefined, 5_000, "c 在前两个让出槽位后才开跑");
    release.c();
    await waitFor(() => q.get("c")?.state === "done", 5_000, "c done");
    expect(peak).toBe(2);                                    // 峰值并发从未超过 2
  });

  it("心跳：长任务在跑的过程中租约被持续续期，不会被别人抢走", async () => {
    q.enqueue({ jobId: "long", payload: "p" });
    let finish: (() => void) | null = null;
    makePool(async () => {
      await new Promise<void>((r) => { finish = r; });
      return { status: "done" };
    }, { leaseMs: 400, heartbeatMs: 80 }).start();

    await waitFor(() => finish !== null, 5_000, "long 开始跑");
    const first = q.get("long")!.leasedUntil!;
    await sleep(700);                                   // 远超一个租约周期
    expect(q.get("long")?.state).toBe("leased");
    expect(q.get("long")!.leasedUntil!).toBeGreaterThan(first);
    finish!();
    await waitFor(() => q.get("long")?.state === "done", 5_000, "long done");
  });

  it("drain：停止认领新任务，并把在途租约交还（不判失败）", async () => {
    q.enqueue({ jobId: "running", payload: "p" });
    q.enqueue({ jobId: "waiting", payload: "p" });
    let started = false;
    const pool = makePool(async () => {
      started = true;
      await new Promise<never>(() => {});
      throw new Error("unreachable");
    }, { concurrency: 1 });
    pool.start();
    await waitFor(() => started, 5_000, "running 开始跑");

    await pool.drain(100);                              // 宽限期内任务不会结束
    expect(q.get("running")?.state).toBe("queued");     // 交还，而不是失败
    expect(q.get("running")?.lastError).toBeNull();
    expect(q.get("waiting")?.state).toBe("queued");     // 排水期间不再认领
    expect(pool.inFlightCount).toBe(0);
  });

  it("drain 幂等，且 drain 之后 notify/start 不会再认领任何任务", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const pool = makePool(async () => ({ status: "done" }));
    await pool.drain(50);
    await pool.drain(50);
    pool.start();
    pool.notify();
    await sleep(150);
    expect(q.get("j1")?.state).toBe("queued");
    expect(q.get("j1")?.attempts).toBe(0);
  });

  it("异步 claim 若在 drain 完成后才返回，必须归还刚取得的租约且不启动任务", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    let claimStarted!: () => void;
    const started = new Promise<void>((resolve) => { claimStarted = resolve; });
    let releaseClaim!: () => void;
    const claimGate = new Promise<void>((resolve) => { releaseClaim = resolve; });
    let ran = false;
    const asyncQueue: AsyncQueueAdapter = {
      enqueue: async (input) => q.enqueue(input),
      claim: async (owner, leaseMs) => {
        claimStarted();
        await claimGate;
        return q.claim(owner, leaseMs);
      },
      heartbeat: async (leaseId, extendMs) => q.heartbeat(leaseId, extendMs),
      holdsLease: async (leaseId) => q.holdsLease(leaseId),
      complete: async (leaseId) => q.complete(leaseId),
      fail: async (leaseId, error) => q.fail(leaseId, error),
      cancel: async (jobId) => q.cancel(jobId),
      recoverExpiredLeases: async () => q.recoverExpiredLeases(),
      releaseOwned: async (owner) => q.releaseOwned(owner),
      get: async (jobId) => q.get(jobId),
      stats: async () => q.stats(),
      purgeTerminal: async (before) => q.purgeTerminal(before),
    };
    const pool = new QueueWorkerPool({
      queue: asyncQueue,
      owner: "pool",
      concurrency: 1,
      pollMs: 5_000,
      run: async () => { ran = true; return { status: "done" }; },
    });
    pools.push(pool);
    pool.start();
    await started;

    await pool.drain(0);
    releaseClaim();
    await waitFor(() => q.get("j1")?.state === "queued" && q.get("j1")?.attempts === 1, 2_000, "迟到租约被归还");
    expect(ran).toBe(false);
    expect(pool.inFlightCount).toBe(0);
  });

  it("notify 立即唤醒轮询（入队后无需等待一个完整 poll 周期）", async () => {
    const pool = makePool(async () => ({ status: "done" }), { pollMs: 5_000 });
    pool.start();
    await sleep(50);
    q.enqueue({ jobId: "j1", payload: "p" });
    pool.notify();
    await waitFor(() => q.get("j1")?.state === "done", 2_000, "notify 后立刻被处理");
  });
});

// ── codex review round 1 修复的用例（全部 test-first）─────────────────────────

describe("QueueWorkerPool：租约丢失后必须停止执行（P1：fencing 不能只护住队列状态）", () => {
  it("心跳发现租约已失 → 通过 AbortSignal 通知任务体停下（不再继续写业务数据）", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    let signal: AbortSignal | undefined;
    let finished = false;
    makePool(async (_l, s) => {
      signal = s;
      await new Promise<void>((r) => { s.addEventListener("abort", () => r()); });
      finished = true;
      return { status: "done" };
    }, { leaseMs: 1_000, heartbeatMs: 60 }).start();

    await waitFor(() => signal !== undefined, 5_000, "任务体开始执行");
    expect(signal!.aborted).toBe(false);

    // 另一个 worker 把任务抢走（模拟"本 worker 卡住太久，租约过期被接管"）
    q.cancel("j1");                                   // 取消会立刻作废当前租约
    await waitFor(() => signal!.aborted, 5_000, "租约丢失后任务体被 abort");
    await waitFor(() => finished, 5_000, "任务体收到 abort 后收尾");
  });

  it("complete 返回 stale-lease 时不得报告成功（onDone 不触发，onStale 触发）", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const done: string[] = [];
    const stale: string[] = [];
    let release!: () => void;
    makePool(async () => {
      await new Promise<void>((r) => { release = r; });
      return { status: "done" };
    }, {
      leaseMs: 60_000, heartbeatMs: 30_000,           // 心跳不会在测试期内触发
      onDone: (l) => done.push(l.jobId),
      onStale: (l) => stale.push(l.jobId),
    }).start();

    await waitFor(() => release !== undefined, 5_000, "j1 开始跑");
    q.cancel("j1");                                   // 租约在任务返回之前作废
    release();
    await waitFor(() => stale.length === 1, 5_000, "stale 回调");
    expect(done).toEqual([]);                          // 关键：不得当成功上报
    expect(q.get("j1")?.state).toBe("cancelled");      // 也不得把取消态改回 done
  });

  it("fail 返回 stale-lease 时同样不触发 retry/dead-letter 回调", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const retried: string[] = [];
    const dead: string[] = [];
    const stale: string[] = [];
    let release!: () => void;
    makePool(async () => {
      await new Promise<void>((r) => { release = r; });
      return { status: "failed", error: "late failure" };
    }, {
      leaseMs: 60_000, heartbeatMs: 30_000,
      onRetry: (l) => retried.push(l.jobId),
      onDeadLetter: (l) => dead.push(l.jobId),
      onStale: (l) => stale.push(l.jobId),
    }).start();

    await waitFor(() => release !== undefined, 5_000, "j1 开始跑");
    q.cancel("j1");
    release();
    await waitFor(() => stale.length === 1, 5_000, "stale 回调");
    expect(retried).toEqual([]);
    expect(dead).toEqual([]);
    expect(q.get("j1")?.lastError).toBeNull();         // 取消态不得被写上迟到的错误
  });

  it("drain 宽限期用尽后先 abort 在途任务，再交还租约（濒死进程不许继续写）", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    let signal: AbortSignal | undefined;
    const pool = makePool(async (_l, s) => {
      signal = s;
      await new Promise<never>(() => {});
      throw new Error("unreachable");
    });
    pool.start();
    await waitFor(() => signal !== undefined, 5_000, "j1 开始跑");

    await pool.drain(100);
    expect(signal!.aborted).toBe(true);
    expect(q.get("j1")?.state).toBe("queued");
  });
});

describe("QueueWorkerPool：不安全的心跳配置必须被夹住（P2）", () => {
  it("heartbeatMs >= leaseMs 时被夹到 leaseMs/2，活着的 worker 不会例行丢租约", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    let release!: () => void;
    const pool = makePool(async () => {
      await new Promise<void>((r) => { release = r; });
      return { status: "done" };
    }, { leaseMs: 1_000, heartbeatMs: 5_000 });        // 荒谬配置：心跳比租约还长
    expect(pool.effectiveHeartbeatMs).toBe(500);
    pool.start();

    await waitFor(() => release !== undefined, 5_000, "j1 开始跑");
    await sleep(1_600);                                 // 远超一个租约周期
    expect(q.get("j1")?.state).toBe("leased");          // 心跳跟上了，没丢租约
    release();
    await waitFor(() => q.get("j1")?.state === "done", 5_000, "j1 done");
  });
});

describe("QueueWorkerPool：claim 抛错（例如写锁 SQLITE_BUSY）不得让池子死掉", () => {
  it("claim 连续抛错时上报 onError，锁释放后自动恢复处理", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    let failClaims = 3;
    const errors: string[] = [];
    // 显式委托：不能用 {...q} —— q 是 class 实例，展开只拿到自有字段，
    // 原型上的方法一个都不会被复制（那样池子会在别的地方炸掉，测试就变成"因错误的理由变红"）。
    const flaky: QueueAdapter = {
      enqueue: (i) => q.enqueue(i),
      claim: (owner, leaseMs) => {
        if (failClaims-- > 0) throw new Error("SQLITE_BUSY: database is locked");
        return q.claim(owner, leaseMs);
      },
      heartbeat: (l, ms) => q.heartbeat(l, ms),
      holdsLease: (l) => q.holdsLease(l),
      complete: (l) => q.complete(l),
      fail: (l, e) => q.fail(l, e),
      cancel: (id) => q.cancel(id),
      recoverExpiredLeases: () => q.recoverExpiredLeases(),
      releaseOwned: (o) => q.releaseOwned(o),
      get: (id) => q.get(id),
      stats: () => q.stats(),
      purgeTerminal: (b) => q.purgeTerminal(b),
    };
    const pool = new QueueWorkerPool({
      queue: flaky, owner: "pool", concurrency: 1, leaseMs: 2_000, heartbeatMs: 200, pollMs: 20,
      run: async () => ({ status: "done" }),
      onError: (_e, ctx) => errors.push(ctx),
    });
    pools.push(pool);
    pool.start();

    await waitFor(() => q.get("j1")?.state === "done", 5_000, "锁释放后 j1 被处理");
    expect(errors.filter((c) => c === "claim").length).toBeGreaterThanOrEqual(3);
  });
});

describe("QueueWorkerPool：心跳异常也必须导向 abort（P1，round 2）", () => {
  it("心跳持续抛异常（例如 SQLITE_BUSY）超过一个租约周期 → 自认失租并 abort 任务体", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    let signal: AbortSignal | undefined;
    const blindQueue: QueueAdapter = {
      enqueue: (i) => q.enqueue(i),
      claim: (o, l) => q.claim(o, l),
      // 认领之后每一次心跳都炸：worker 从此无法证明自己还持有租约
      heartbeat: () => { throw new Error("SQLITE_BUSY: database is locked"); },
      holdsLease: (l) => q.holdsLease(l),
      complete: (l) => q.complete(l),
      fail: (l, e) => q.fail(l, e),
      cancel: (id) => q.cancel(id),
      recoverExpiredLeases: () => q.recoverExpiredLeases(),
      releaseOwned: (o) => q.releaseOwned(o),
      get: (id) => q.get(id),
      stats: () => q.stats(),
      purgeTerminal: (b) => q.purgeTerminal(b),
    };
    const pool = new QueueWorkerPool({
      queue: blindQueue, owner: "pool", concurrency: 1, leaseMs: 1_000, heartbeatMs: 100, pollMs: 20,
      run: async (_l, s) => {
        signal = s;
        await new Promise<void>((r) => { s.addEventListener("abort", () => r()); });
        return { status: "failed", error: "aborted" };
      },
    });
    pools.push(pool);
    pool.start();

    await waitFor(() => signal !== undefined, 5_000, "j1 开始跑");
    expect(signal!.aborted).toBe(false);
    // 一个租约周期内心跳一次都没成功 → 必须自认失租
    await waitFor(() => signal!.aborted, 5_000, "心跳全失败后自认失租并 abort");
  });

  it("心跳正常时不会误判失租（自认失租的判据不能太激进）", async () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    let signal: AbortSignal | undefined;
    let release!: () => void;
    makePool(async (_l, s) => {
      signal = s;
      await new Promise<void>((r) => { release = r; });
      return { status: "done" };
    }, { leaseMs: 1_000, heartbeatMs: 100 }).start();

    await waitFor(() => release !== undefined, 5_000, "j1 开始跑");
    await sleep(1_500);                       // 跨过一个半租约周期
    expect(signal!.aborted).toBe(false);      // 心跳一直成功 → 绝不 abort
    release();
    await waitFor(() => q.get("j1")?.state === "done", 5_000, "j1 done");
  });
});
