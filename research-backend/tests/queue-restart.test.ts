// RM-3A：进程死亡后的恢复证明（真实子进程，真实信号）。
//
// 这是 RM-3A 存在的理由：旧实现在每次启动时调用 failInterrupted()，把所有
// queued/running 任务硬失败为 "服务重启，任务中断，请重新提交"。新契约是：
//   * SIGTERM（优雅）：排水时交还租约 → 重启后立即被重新认领，任务继续
//   * SIGKILL / kill -9（无优雅路径）：租约自然过期 → 被回收成可认领，任务继续
// 两条路径下任务都**不得**变成 failed/dead。
import { spawn } from "node:child_process";
import type { ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";

type PipedChild = ChildProcessByStdio<null, Readable, Readable>;
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "../src/db";
import type { QueueAdapter } from "../src/queue/port";
import { createSqliteQueue } from "../src/queue/sqlite-queue";

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, "..");
// 刻意用 `node --import tsx <script>` 而不是 tsx 的 CLI：
// tsx CLI 会再 fork 一个孙进程去跑脚本，于是 SIGKILL 只打到包装进程，
// 真正的 worker 活得好好的、继续心跳 —— 那样的 "kill -9 测试" 会因为
// 错误的理由变绿（本仓已实测踩到）。--import 形态只有一个进程。
const TSX_IMPORT = ["--import", "tsx"] as const;
const workerChild = join(here, "helpers", "rm3a-worker-child.ts");

let tmp: string;
let dbPath: string;
let db: Db;
let q: QueueAdapter;
const children: PipedChild[] = [];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "rm3a-restart-"));
  dbPath = join(tmp, "research.db");
  db = new Db(dbPath);
  q = createSqliteQueue(db);
});

afterEach(() => {
  for (const c of children) if (c.exitCode === null) c.kill("SIGKILL");
  children.length = 0;
  rmSync(tmp, { recursive: true, force: true });
});

function startWorker(owner: string, leaseMs: number, graceMs = 300): {
  child: PipedChild;
  out: () => string;
} {
  const child = spawn(process.execPath, [...TSX_IMPORT, workerChild, dbPath, owner, String(leaseMs), String(graceMs)], {
    cwd: backendRoot,
    stdio: ["ignore", "pipe", "pipe"],
    // vitest 会往 NODE_OPTIONS 里塞自己的 loader；原样继承会让子进程被 vitest
    // 的运行时接管（进而根本跑不起来）。子进程要的是干净的 Node + tsx。
    env: { ...process.env, NODE_OPTIONS: "", NODE_V8_COVERAGE: "" },
  });
  children.push(child);
  let buf = "";
  child.stdout.on("data", (d) => { buf += String(d); });
  child.stderr.on("data", (d) => { buf += String(d); });
  child.on("error", (e) => { buf += `SPAWN-ERROR ${e.message}\n`; });
  return { child, out: () => buf };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 等子进程真正退出。已经退出过的进程不会再发 'exit'，所以先查 exitCode。 */
function whenExited(c: PipedChild): Promise<number> {
  if (c.exitCode !== null) return Promise.resolve(c.exitCode);
  return new Promise((res) => c.on("exit", (code) => res(code ?? -1)));
}

async function waitFor(pred: () => boolean, timeoutMs: number, what: string, out?: () => string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pred()) return;
    await sleep(25);
  }
  throw new Error(`timed out waiting for: ${what}\n--- child output ---\n${out?.() ?? "(none)"}`);
}

describe("RM-3A 恢复：SIGTERM 优雅停机后任务继续，而不是被判失败", () => {
  it("排水→重启：任务回到可认领并被新进程重新认领（旧实现在这里会写死 status=failed）", async () => {
    q.enqueue({ jobId: "j1", payload: '{"company":"Restart Co"}' });

    const w1 = startWorker("worker-1", 30_000, 300);
    await waitFor(() => w1.out().includes("CLAIMED j1"), 20_000, "worker-1 认领 j1", w1.out);
    expect(q.get("j1")?.state).toBe("leased");

    const exited = whenExited(w1.child);
    w1.child.kill("SIGTERM");
    expect(await exited).toBe(0);                       // 优雅退出
    expect(w1.out()).toContain("DRAINED");

    // 关键断言：任务**没有**被判失败，而是回到可认领
    const e = q.get("j1")!;
    expect(e.state).toBe("queued");
    expect(e.lastError).toBeNull();
    expect(e.attempts).toBe(1);

    // 重启：新进程立刻接手同一个任务（工作继续）
    const w2 = startWorker("worker-2", 30_000, 300);
    await waitFor(() => w2.out().includes("CLAIMED j1"), 20_000, "worker-2 重新认领 j1", w2.out);
    expect(w2.out()).toContain("attempt=2");
    expect(q.get("j1")?.owner).toBe("worker-2");
  }, 90_000);
});

describe("RM-3A 恢复：kill -9 完全没有优雅路径时，靠租约过期回收", () => {
  it("SIGKILL 后任务仍是 leased（未失败）；租约到期后被回收成可认领并被重新投递", async () => {
    const LEASE = 1_500;
    q.enqueue({ jobId: "j1", payload: "{}" });

    const w1 = startWorker("worker-1", LEASE, 300);
    await waitFor(() => w1.out().includes("CLAIMED j1"), 20_000, "worker-1 认领 j1", w1.out);

    const killed = whenExited(w1.child);
    w1.child.kill("SIGKILL");                           // kill -9：没有任何收尾机会
    await killed;

    // 立刻：任务仍被租约保护着，既没失败也不可被抢
    const mid = q.get("j1")!;
    expect(mid.state).toBe("leased");
    expect(mid.lastError).toBeNull();
    expect(q.claim("intruder", 5_000)).toBeUndefined();

    // 租约自然过期后：回收成可认领（**不是** failed / dead）
    await sleep(LEASE + 600);
    expect(q.recoverExpiredLeases()).toBe(1);
    const after = q.get("j1")!;
    expect(after.state).toBe("queued");
    expect(after.leaseId).toBeNull();
    expect(after.owner).toBeNull();
    expect(after.lastError).toBeNull();

    // 新进程接手，attempt 递增到 2（at-least-once：任务体可能被执行一次以上）
    const w2 = startWorker("worker-2", 30_000, 300);
    await waitFor(() => w2.out().includes("CLAIMED j1"), 20_000, "worker-2 重新认领 j1", w2.out);
    expect(w2.out()).toContain("attempt=2");
  }, 90_000);

  it("即便没人显式调用 recoverExpiredLeases，过期租约也会在下一次 claim 时被自动接管", async () => {
    const LEASE = 1_200;
    q.enqueue({ jobId: "j1", payload: "{}" });
    const w1 = startWorker("worker-1", LEASE, 300);
    await waitFor(() => w1.out().includes("CLAIMED j1"), 20_000, "worker-1 认领 j1", w1.out);
    const killed = whenExited(w1.child);
    w1.child.kill("SIGKILL");
    await killed;

    await sleep(LEASE + 400);
    const taken = q.claim("takeover", 5_000);
    expect(taken?.jobId).toBe("j1");
    expect(taken?.attempt).toBe(2);
  }, 60_000);
});
