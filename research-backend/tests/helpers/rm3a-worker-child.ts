// RM-3A 测试夹具：独立进程的 worker（tests/queue-restart.test.ts 用）。
//
// 跑真实的 QueueWorkerPool，任务体永不结束（模拟"正在跑的长任务"），
// 因此父进程可以在任意时刻用 SIGTERM（优雅）或 SIGKILL（kill -9，无优雅路径）
// 把它打断，再对队列状态断言。
//
// 用法：tsx rm3a-worker-child.ts <dbPath> <owner> <leaseMs> <graceMs>
// 输出：CLAIMED <jobId>（每认领一个打印一行）；SIGTERM 后打印 DRAINED 并 exit 0。
import { Db } from "../../src/db";
import { createSqliteQueue } from "../../src/queue/sqlite-queue";
import { QueueWorkerPool } from "../../src/queue/worker";

const [dbPath, owner, leaseRaw, graceRaw] = process.argv.slice(2);
const leaseMs = Number(leaseRaw ?? 30_000);
const graceMs = Number(graceRaw ?? 300);

const db = new Db(dbPath);
const queue = createSqliteQueue(db);

const pool = new QueueWorkerPool({
  queue,
  owner,
  concurrency: 1,
  leaseMs,
  heartbeatMs: Math.max(50, Math.floor(leaseMs / 4)),
  pollMs: 50,
  run: async (lease) => {
    process.stdout.write(`CLAIMED ${lease.jobId} attempt=${lease.attempt}\n`);
    await new Promise<never>(() => { /* 永不结束：这就是"正在跑的任务" */ });
    throw new Error("unreachable");
  },
});

// QueueWorkerPool 的定时器全部 unref —— 队列本身绝不该把进程钉住不退
// （生产里是 HTTP server 在维持事件循环）。这个夹具没有 server，
// 所以自己拿一个 ref 住的 keepalive，模拟"长驻服务进程"。
const keepalive = setInterval(() => { /* 维持事件循环 */ }, 1_000);

// 启动恢复：过期/孤儿租约回到可认领（绝不硬失败）——与 index.ts 组合根同一调用。
const recovered = queue.recoverExpiredLeases();
process.stdout.write(`RECOVERED ${recovered}\n`);
pool.start();

process.on("SIGTERM", () => {
  void pool.drain(graceMs).then(() => {
    clearInterval(keepalive);
    process.stdout.write("DRAINED\n");
    process.exit(0);
  });
});
