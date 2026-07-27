// RM-3A：队列表迁移。**纯增量、幂等、可逆**。
//
// 零漂移契约（tests/queue-migration.test.ts 强制）：
//   * 不 ALTER / 不 UPDATE / 不 DROP 任何既有对象（jobs / sections / reports /
//     corpus_docs / corpus_fts…）——生产库里那 48 条 C0 历史任务一个字节都不许动；
//   * 只新增 job_queue 表与 idx_job_queue_* 索引；
//   * 连续应用任意次结果相同（全部 IF NOT EXISTS）；
//   * revertQueueSchema() 把 schema 逐字节还原到迁移前（只删本迁移新增的对象）。
//
// 为什么另起一张表、而不是往 jobs 上加列：加列会改写 jobs 的 DDL 文本，
// 让"历史行零漂移"的证明变成"结构变了但数据没变"的弱主张；另起一张表则
// 让业务表在迁移前后**逐字节相同**，也让队列在 RM-3B 换到 PostgreSQL 时可以整块搬走。
import type Database from "better-sqlite3";

/** SQLite 写锁竞争时的等待上限：跨进程认领必须等锁，而不是立刻 SQLITE_BUSY 失败。 */
export const DEFAULT_BUSY_TIMEOUT_MS = 5_000;

const DDL = `
CREATE TABLE IF NOT EXISTS job_queue (
  job_id          TEXT PRIMARY KEY,
  payload         TEXT NOT NULL,
  idempotency_key TEXT,
  state           TEXT NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 0,
  max_attempts    INTEGER NOT NULL,
  next_run_at     INTEGER NOT NULL,
  lease_id        TEXT,
  owner           TEXT,
  leased_until    INTEGER,
  last_error      TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
-- 认领扫描走这条索引：先按状态收敛，再按 next_run_at 取最早到期的一条。
CREATE INDEX IF NOT EXISTS idx_job_queue_claim ON job_queue (state, next_run_at);
-- 过期租约回收扫描。
CREATE INDEX IF NOT EXISTS idx_job_queue_lease ON job_queue (state, leased_until);
-- fencing token 校验（heartbeat/complete/fail 都按 lease_id 定位）。
CREATE INDEX IF NOT EXISTS idx_job_queue_lease_id ON job_queue (lease_id);
-- 幂等键唯一性由数据库保证：并发的同键入队只可能有一个赢家。
-- 部分索引（WHERE ... NOT NULL）让"没有幂等键"的任务互不干扰。
CREATE UNIQUE INDEX IF NOT EXISTS idx_job_queue_idempotency
  ON job_queue (idempotency_key) WHERE idempotency_key IS NOT NULL;
`;

/** 本迁移新增的全部 schema 对象（revert 只删这些，绝不多删一个）。 */
export const QUEUE_SCHEMA_OBJECTS = {
  tables: ["job_queue"],
  indexes: [
    "idx_job_queue_claim",
    "idx_job_queue_lease",
    "idx_job_queue_lease_id",
    "idx_job_queue_idempotency",
  ],
} as const;

/**
 * 应用队列 schema。幂等：重复调用（例如每次进程启动）无副作用。
 * 同时设置 busy_timeout —— 跨进程并发认领依赖它把写锁竞争变成等待而不是报错。
 */
export function applyQueueSchema(d: Database.Database, busyTimeoutMs = DEFAULT_BUSY_TIMEOUT_MS): void {
  d.pragma(`busy_timeout = ${Number(busyTimeoutMs)}`);
  d.exec(DDL);
}

/** 回滚：只删本迁移新增的对象，业务表与其数据完全不受影响。幂等。 */
export function revertQueueSchema(d: Database.Database): void {
  for (const idx of QUEUE_SCHEMA_OBJECTS.indexes) d.exec(`DROP INDEX IF EXISTS ${idx}`);
  for (const t of QUEUE_SCHEMA_OBJECTS.tables) d.exec(`DROP TABLE IF EXISTS ${t}`);
}
