// RM-3A：worker 池（替代 src/queue.ts 的进程内 FIFO）。
// 池子只负责"认领 → 跑 → 提交/失败 → 心跳 → 排水"，一切持久语义都在 QueueAdapter 里。
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "../src/db";
import type { Lease, QueueAdapter } from "../src/queue/port";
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
  run: (l: Lease) => Promise<{ status: "done" } | { status: "failed"; error: string }>,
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

  it("notify 立即唤醒轮询（入队后无需等待一个完整 poll 周期）", async () => {
    const pool = makePool(async () => ({ status: "done" }), { pollMs: 5_000 });
    pool.start();
    await sleep(50);
    q.enqueue({ jobId: "j1", payload: "p" });
    pool.notify();
    await waitFor(() => q.get("j1")?.state === "done", 2_000, "notify 后立刻被处理");
  });
});
