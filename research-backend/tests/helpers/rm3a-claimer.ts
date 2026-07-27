// RM-3A 测试夹具：独立进程的认领者（tests/queue-concurrency.test.ts 用）。
//
// 为什么必须是独立进程：better-sqlite3 是同步驱动，同一进程内的两个"worker"
// 天然被 JS 单线程串行化 —— 那样的"并发测试"会因为错误的理由变绿。
// 真正的竞争只有跨进程、跨连接才存在，所以这里 fork 出真实的第二个写者。
//
// 起跑对齐分两步，都走数据库、不依赖墙钟约定（墙钟版实测会退化成单进程测试：
// 先起来的那个能在几毫秒内把整个队列抽干）：
//   1) 各自在 rm3a_barrier 登记，忙等到所有参与者都登记完毕；
//   2) 忙等 rm3a_go —— 父进程**确认两个子进程都已就位之后**才灌任务并放行。
// 于是两个进程在任务出现的那一刻都已经在热循环里，谁都没有启动延迟的优势。
//
// 用法：node --import tsx rm3a-claimer.ts <dbPath> <owner> <expectedPeers> <idleExitMs>
// 输出：一行 JSON —— { owner, claimed: string[] }
import { Db } from "../../src/db";
import { createSqliteQueue } from "../../src/queue/sqlite-queue";

const [dbPath, owner, peersRaw, idleExitRaw] = process.argv.slice(2);
const expectedPeers = Number(peersRaw ?? 2);
const idleExitMs = Number(idleExitRaw ?? 1_000);

const db = new Db(dbPath);
const q = createSqliteQueue(db);

db.raw.prepare("INSERT OR IGNORE INTO rm3a_barrier (owner) VALUES (?)").run(owner);
const peers = db.raw.prepare("SELECT count(*) AS c FROM rm3a_barrier");
const go = db.raw.prepare("SELECT count(*) AS c FROM rm3a_go");
const deadline = Date.now() + 30_000;
const spinUntil = (pred: () => boolean, what: string): void => {
  while (!pred()) if (Date.now() > deadline) throw new Error(`${owner}: ${what} timeout`);
};
spinUntil(() => (peers.get() as { c: number }).c >= expectedPeers, "barrier");
spinUntil(() => (go.get() as { c: number }).c > 0, "go");

/** 每次认领后占住极短的一小段时间：把抽干队列的总时长拉到远大于调度抖动， */
/** 让两个进程必然都分到任务 —— 竞争本身不受影响（认领仍是无间隙的热循环）。 */
const hold = (us: number): void => {
  const end = process.hrtime.bigint() + BigInt(us) * 1000n;
  while (process.hrtime.bigint() < end) { /* busy */ }
};

const claimed: string[] = [];
let lastHit = Date.now();
for (;;) {
  const lease = q.claim(owner, 30_000);
  if (lease) {
    claimed.push(lease.jobId);
    hold(300);
    // 立刻提交：任务离开可认领集合，任何"第二次认领"都只可能来自重复认领缺陷本身。
    q.complete(lease.leaseId);
    lastHit = Date.now();
    continue;
  }
  if (Date.now() - lastHit > idleExitMs) break;
}

process.stdout.write(`${JSON.stringify({ owner, claimed })}\n`);
