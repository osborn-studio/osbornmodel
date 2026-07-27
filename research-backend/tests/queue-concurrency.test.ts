// RM-3A：并发认领互斥证明（两个真实进程抢同一个 SQLite 队列）。
//
// 反面教材：同进程内起两个"worker"跑不出竞争 —— better-sqlite3 是同步驱动，
// JS 单线程会把它们串行化，测试会因为错误的理由变绿。所以这里 fork 出两个
// 真实进程、各自持有独立的 SQLite 连接，在同一墙钟时刻开抢。
//
// 断言的是**精确划分**：两个进程认领到的集合必须无交集、并集恰好等于全部任务，
// 并且每个任务的 attempts 恰好为 1（任何一次重复认领都会把某个 attempts 顶到 2）。
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { createSqliteQueue } from "../src/queue/sqlite-queue";

const execFileAsync = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, "..");
// 刻意用 `node --import tsx <script>` 而不是 tsx 的 CLI：
// tsx CLI 会再 fork 一个孙进程去跑脚本，于是 SIGKILL 只打到包装进程，
// 真正的 worker 活得好好的、继续心跳 —— 那样的 "kill -9 测试" 会因为
// 错误的理由变绿（本仓已实测踩到）。--import 形态只有一个进程。
const TSX_IMPORT = ["--import", "tsx"] as const;
const claimer = join(here, "helpers", "rm3a-claimer.ts");

const JOB_COUNT = 150;

let tmp: string;
let dbPath: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "rm3a-conc-"));
  dbPath = join(tmp, "research.db");
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("RM-3A 并发认领：两个真实进程绝不重复认领同一任务", () => {
  it(`${JOB_COUNT} 个任务、2 个竞争进程 → 认领集合是精确划分，每个任务恰好被投递 1 次`, async () => {
    const db = new Db(dbPath);
    const q = createSqliteQueue(db);
    const ids = Array.from({ length: JOB_COUNT }, (_, i) => `job-${String(i).padStart(3, "0")}`);
    db.raw.exec("CREATE TABLE IF NOT EXISTS rm3a_barrier (owner TEXT PRIMARY KEY)");
    db.raw.exec("CREATE TABLE IF NOT EXISTS rm3a_go (id INTEGER PRIMARY KEY)");

    // 两阶段起跑（见 helpers/rm3a-claimer.ts）：先等两个子进程都登记到屏障，
    // 再灌任务并放行 —— 任务出现时两个进程都已经在认领热循环里，
    // 谁都没有"先启动"的优势。用墙钟约定实测会退化成单进程测试。
    const run = (owner: string) =>
      execFileAsync(process.execPath, [...TSX_IMPORT, claimer, dbPath, owner, "2", "1000"], {
        cwd: backendRoot,
        timeout: 60_000,
      });
    const pending = [run("worker-A"), run("worker-B")];

    const peers = db.raw.prepare("SELECT count(*) AS c FROM rm3a_barrier");
    const barrierDeadline = Date.now() + 30_000;
    while ((peers.get() as { c: number }).c < 2) {
      if (Date.now() > barrierDeadline) throw new Error("子进程未在 30s 内到达屏障");
      await new Promise((r) => setTimeout(r, 10));
    }
    for (const id of ids) q.enqueue({ jobId: id, payload: "{}" });
    expect(q.stats().queued).toBe(JOB_COUNT);
    db.raw.exec("INSERT INTO rm3a_go (id) VALUES (1)");

    const [a, b] = await Promise.all(pending);
    const parsed = [a, b].map((r) => JSON.parse(r.stdout.trim().split("\n").pop() as string) as {
      owner: string; claimed: string[];
    });

    const [ca, cb] = parsed.map((p) => p.claimed);
    // 两个进程都真的抢到了东西（否则这就退化成"单进程测试"，会因错误的理由变绿）
    expect(ca.length).toBeGreaterThan(0);
    expect(cb.length).toBeGreaterThan(0);

    // 1) 各自内部无重复
    expect(new Set(ca).size).toBe(ca.length);
    expect(new Set(cb).size).toBe(cb.length);
    // 2) 两者无交集
    const overlap = ca.filter((id) => cb.includes(id));
    expect(overlap).toEqual([]);
    // 3) 并集恰好等于全部任务
    expect([...ca, ...cb].sort()).toEqual([...ids].sort());
    // 4) 落库事实：每个任务恰好被投递一次，且全部终结为 done
    const rows = db.raw
      .prepare("SELECT job_id, attempts, state FROM job_queue ORDER BY job_id")
      .all() as { job_id: string; attempts: number; state: string }[];
    expect(rows.length).toBe(JOB_COUNT);
    expect(rows.filter((r) => r.attempts !== 1)).toEqual([]);
    expect(rows.filter((r) => r.state !== "done")).toEqual([]);
  }, 90_000);
});

// ── codex review round 1 的 P2：证明"等锁"这条路径真的被走到 ────────────────
// 上面的划分用例只能证明结果没有重叠，证明不了 BEGIN IMMEDIATE + busy_timeout
// 这套机制被实际触发过。这里制造一个确定的写锁冲突再断言行为。
describe("RM-3A 写锁竞争：认领在锁上等待，而不是失败或抢跑", () => {
  const holder = join(here, "helpers", "rm3a-lock-holder.ts");

  function holdLock(ms: number): { proc: ReturnType<typeof spawn>; locked: Promise<void> } {
    const proc = spawn(process.execPath, [...TSX_IMPORT, holder, dbPath, String(ms)], {
      cwd: backendRoot,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_OPTIONS: "", NODE_V8_COVERAGE: "" },
    });
    let out = "";
    const locked = new Promise<void>((res, rej) => {
      proc.stdout?.on("data", (d) => {
        out += String(d);
        if (out.includes("LOCKED")) res();
      });
      proc.on("exit", () => rej(new Error(`lock holder exited before LOCKED: ${out}`)));
      setTimeout(() => rej(new Error("lock holder never reported LOCKED")), 20_000).unref();
    });
    return { proc, locked };
  }

  it("另一个进程持有写锁时，claim 会等它释放后成功认领（busy_timeout 生效，不抛 SQLITE_BUSY）", async () => {
    const db = new Db(dbPath);
    const q = createSqliteQueue(db, { busyTimeoutMs: 10_000 });
    q.enqueue({ jobId: "contended", payload: "{}" });

    const HOLD = 600;
    const { proc, locked } = holdLock(HOLD);
    await locked;

    const t0 = Date.now();
    const lease = q.claim("waiter", 30_000);
    const waited = Date.now() - t0;

    expect(lease?.jobId).toBe("contended");
    // 真的等过锁：如果 claim 没有走到"等锁"路径，这里会是个位数毫秒
    expect(waited).toBeGreaterThan(HOLD / 2);
    expect(q.get("contended")?.attempts).toBe(1);
    proc.kill("SIGKILL");
  }, 60_000);

  it("busy_timeout 小于持锁时长时 claim 抛 SQLITE_BUSY —— 这是被记录的边界，且池子能自愈", async () => {
    const db = new Db(dbPath);
    const q = createSqliteQueue(db, { busyTimeoutMs: 50 });
    q.enqueue({ jobId: "starved", payload: "{}" });

    const { proc, locked } = holdLock(1_500);
    await locked;

    // 边界行为：等不到锁就报错，绝不"绕过锁直接认领"（那才是灾难）
    expect(() => q.claim("waiter", 30_000)).toThrowError(/SQLITE_BUSY|database is locked/i);
    expect(q.get("starved")?.state).toBe("queued");
    expect(q.get("starved")?.attempts).toBe(0);

    // 锁释放后照常可认领：认领失败只是延迟，不产生任何持久损坏
    await new Promise<void>((r) => proc.on("exit", () => r()));
    expect(q.claim("waiter", 30_000)?.jobId).toBe("starved");
  }, 60_000);
});
