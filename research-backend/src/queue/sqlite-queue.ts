// RM-3A：QueueAdapter 端口的 SQLite 实现。
//
// 本文件是 src/ 里唯三消费底层 better-sqlite3 句柄的位置
// （另两处：storage/sqlite.ts —— 唯一的值导入方；providers/search/sqlite-corpus.ts）。
// 队列刻意复用 JobStorage 的**同一个连接**：ADR-RM-003 的单写者约束要求同一个
// 数据库文件在进程内只被打开一次。
//
// ── 认领为什么不可能重复（这是整个模块的核心）────────────────────────────────
// SQLite 没有 `FOR UPDATE SKIP LOCKED`，但它给了更强的东西：**写事务全序**。
// WAL 模式下同一时刻只有一个写者。认领做成一个 `BEGIN IMMEDIATE` 事务：
//   1) BEGIN IMMEDIATE 在**读取候选行之前**就拿到写锁（不是 DEFERRED 的
//      "先读、写时再升级" —— 那种升级会撞上 SQLITE_BUSY_SNAPSHOT，且存在
//      读到旧快照的 TOCTOU 窗口）；
//   2) 在锁内 SELECT 出一条候选，再 UPDATE 它；
//   3) UPDATE 带 compare-and-set 谓词（state 与 lease_id 必须仍等于刚读到的值），
//      即使前两条推理出错，写本身也只会在行未被改动时命中。
// 于是两个并发认领者只能串行：先到者持锁完成 SELECT+UPDATE 并提交；后到者
// 在 busy_timeout 内等待，拿到锁后重新求值谓词，看到那一行已经是 leased、
// leased_until 在未来，于是跳过它、取下一条。应用层不存在"先读后写"的裂缝。
// 跨进程验证见 tests/queue-concurrency.test.ts（两个真实进程抢 150 个任务，
// 断言精确划分且每个任务 attempts 恰好为 1）。
//
// 僵尸 worker：租约过期被别人接管后，旧 worker 手里的 leaseId 已不再是行上的
// lease_id，它后续的 heartbeat/complete/fail 全部匹配不到行 → 一律 stale，
// 无法污染新一轮执行。这就是 fencing token。
import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import type { SqliteJobStorage } from "../storage/sqlite";
import { applyQueueSchema, DEFAULT_BUSY_TIMEOUT_MS } from "./migrations";
import {
  IdempotencyConflictError,
  PayloadConflictError,
  type CommitResult,
  type EnqueueInput,
  type EnqueueOutcome,
  type FailureOutcome,
  type Lease,
  type QueueAdapter,
  type QueueEntry,
  type QueueState,
  type QueueStats,
} from "./port";

export interface SqliteQueueOptions {
  /** 时钟注入点。缺省 = 数据库自己的时钟（见 port.ts 的时钟说明）。 */
  now?: () => number;
  /** 未显式指定 maxAttempts 时的投递次数上限。 */
  defaultMaxAttempts?: number;
  /** 退避基数：第 n 次失败后等待 min(base * 2^(n-1), max)。 */
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  busyTimeoutMs?: number;
  /**
   * 租约到期时间的绝对上限（相对 now）。默认 15 分钟。
   * 作用是给"时钟异常"兜底（codex review round 2 的 P1）：墙钟向前暴跳期间
   * 落下的 leased_until 可能被推到天边，时钟回正后再也没人能回收它。
   * 超出这个上限的到期时间一律视为**损坏值**，按已过期处理。
   */
  maxLeaseMs?: number;
}

const TERMINAL: QueueState[] = ["done", "failed", "dead", "cancelled"];

interface Row {
  job_id: string;
  payload: string;
  idempotency_key: string | null;
  state: QueueState;
  attempts: number;
  max_attempts: number;
  next_run_at: number;
  lease_id: string | null;
  owner: string | null;
  leased_until: number | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
}

const toEntry = (r: Row): QueueEntry => ({
  jobId: r.job_id,
  payload: r.payload,
  state: r.state,
  attempts: r.attempts,
  maxAttempts: r.max_attempts,
  nextRunAt: r.next_run_at,
  leaseId: r.lease_id,
  owner: r.owner,
  leasedUntil: r.leased_until,
  lastError: r.last_error,
  idempotencyKey: r.idempotency_key,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export class SqliteQueue implements QueueAdapter {
  private readonly d: Database.Database;
  private readonly now: () => number;
  private readonly defaultMaxAttempts: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly maxLeaseMs: number;

  constructor(handle: Database.Database, opts: SqliteQueueOptions = {}) {
    this.d = handle;
    applyQueueSchema(this.d, opts.busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS);
    const dbClock = this.d.prepare("SELECT CAST(unixepoch('subsec') * 1000 AS INTEGER) AS t");
    this.now = opts.now ?? (() => (dbClock.get() as { t: number }).t);
    this.defaultMaxAttempts = Math.max(1, opts.defaultMaxAttempts ?? 3);
    this.backoffBaseMs = Math.max(0, opts.backoffBaseMs ?? 1_000);
    this.backoffMaxMs = Math.max(this.backoffBaseMs, opts.backoffMaxMs ?? 60_000);
    this.maxLeaseMs = Math.max(1_000, opts.maxLeaseMs ?? 15 * 60_000);
  }

  /** 第 attempt 次投递失败后的退避（毫秒），有上限，故不会无限增长。 */
  private backoffFor(attempt: number): number {
    const raw = this.backoffBaseMs * 2 ** Math.max(0, attempt - 1);
    return Math.min(raw, this.backoffMaxMs);
  }

  private select(jobId: string): Row | undefined {
    return this.d.prepare("SELECT * FROM job_queue WHERE job_id = ?").get(jobId) as Row | undefined;
  }

  private byLease(leaseId: string): Row | undefined {
    return this.d.prepare("SELECT * FROM job_queue WHERE lease_id = ?").get(leaseId) as Row | undefined;
  }

  /**
   * 租约有效性的**唯一**判据（codex review round 3 的 P1）。
   * heartbeat / complete / fail / holdsLease 四处必须用同一套条件，否则会出现
   * 一个"已过期但还没被别人接管"的窗口：fencing 已经正确拦住了业务写，
   * 同一个僵尸 worker 却还能续租（把租约救活、并重置 worker 侧自我失租的计时）
   * 或者提交 / 判失败整条队列条目。
   * 有效 = 状态 leased + lease_id 相符 + 未过期 + 到期时间不在"不可能的未来"
   * （后者是时钟异常留下的损坏值，见 maxLeaseMs）。
   */
  private isLeaseValid(row: Row | undefined, leaseId: string, now: number): boolean {
    return (
      row !== undefined &&
      row.state === "leased" &&
      row.lease_id === leaseId &&
      row.leased_until !== null &&
      row.leased_until > now &&
      row.leased_until <= now + this.maxLeaseMs
    );
  }

  enqueue(input: EnqueueInput): EnqueueOutcome {
    const tx = this.d.transaction((): EnqueueOutcome => {
      const now = this.now();
      // 同一个 jobId 重复入队 → 幂等，但**必须先校验**载荷与幂等键一致
      // （codex review round 1 的 P1：早退会让"同 jobId + 新载荷/新键"静默变成
      //  deduplicated:true，调用方误以为新参数生效了，而那个新键既没被绑上、
      //  也没被消耗，后面还能指向别的任务）。
      const same = this.select(input.jobId);
      if (same) {
        if (same.payload !== input.payload) throw new PayloadConflictError(input.jobId);
        if (input.idempotencyKey !== undefined && input.idempotencyKey !== same.idempotency_key) {
          throw new IdempotencyConflictError(
            input.idempotencyKey,
            same.job_id,
            same.idempotency_key === null
              ? "该任务入队时没有绑定幂等键，不接受事后绑定"
              : `该任务已绑定另一个幂等键 "${same.idempotency_key}"`,
          );
        }
        return { jobId: same.job_id, deduplicated: true };
      }

      if (input.idempotencyKey !== undefined) {
        const byKey = this.d
          .prepare("SELECT * FROM job_queue WHERE idempotency_key = ?")
          .get(input.idempotencyKey) as Row | undefined;
        if (byKey) {
          if (byKey.payload === input.payload) return { jobId: byKey.job_id, deduplicated: true };
          throw new IdempotencyConflictError(input.idempotencyKey, byKey.job_id, "载荷与既有任务不同");
        }
      }

      this.d
        .prepare(
          `INSERT INTO job_queue
             (job_id, payload, idempotency_key, state, attempts, max_attempts,
              next_run_at, lease_id, owner, leased_until, last_error, created_at, updated_at)
           VALUES (@job_id, @payload, @idempotency_key, 'queued', 0, @max_attempts,
                   @next_run_at, NULL, NULL, NULL, NULL, @now, @now)`,
        )
        .run({
          job_id: input.jobId,
          payload: input.payload,
          idempotency_key: input.idempotencyKey ?? null,
          max_attempts: Math.max(1, input.maxAttempts ?? this.defaultMaxAttempts),
          next_run_at: input.runAt ?? now,
          now,
        });
      return { jobId: input.jobId, deduplicated: false };
    });
    return tx.immediate();
  }

  claim(owner: string, leaseMs: number): Lease | undefined {
    const tx = this.d.transaction((): Lease | undefined => {
      const now = this.now();
      // 可认领 = 未达投递上限，且 (到期的 queued) 或 (租约已过期的 leased)。
      // 后半句就是"死掉的 worker 的任务被接管"——注意它绝不把任务判失败。
      // 排序用 rowid 而不是 created_at：created_at 只有毫秒精度，同毫秒入队的
      // 任务会并列，用 rowid 才是真正的入队先后（FIFO）。
      const candidate = this.d
        .prepare(
          `SELECT * FROM job_queue
            WHERE attempts < max_attempts
              AND ( (state = 'queued' AND next_run_at <= @now)
                 OR (state = 'leased' AND leased_until <= @now)
                 -- 到期时间落在"不可能的未来"（超过 now + maxLeaseMs）= 时钟异常
                 -- 期间落下的损坏值，同样按已过期处理，否则它永远回收不回来。
                 OR (state = 'leased' AND leased_until > @ceiling) )
            ORDER BY next_run_at ASC, rowid ASC
            LIMIT 1`,
        )
        .get({ now, ceiling: now + this.maxLeaseMs }) as Row | undefined;
      if (!candidate) return undefined;

      const leaseId = randomUUID();
      // 夹进上限（codex review round 4 的 P1）：leaseMs 大于 maxLeaseMs 时，
      // 不夹的话授出的租约当场就落在"不可能的未来"之外，isLeaseValid 立刻判它无效
      // —— fenced 写全挂、心跳/提交/失败全 stale、队列反复回收同一条任务，
      // 整个队列彻底停摆。适配器自己保证内部自洽，不指望调用方永远配对。
      const leasedUntil = now + Math.min(leaseMs, this.maxLeaseMs);
      // compare-and-set：仅当该行仍处于我们刚读到的状态时才写入。
      // BEGIN IMMEDIATE 已经保证了这一点，这里是第二道保险（也让意图可读）。
      const res = this.d
        .prepare(
          `UPDATE job_queue
              SET state = 'leased', lease_id = @leaseId, owner = @owner,
                  leased_until = @leasedUntil, attempts = attempts + 1, updated_at = @now
            WHERE job_id = @jobId
              AND state = @expectedState
              AND (lease_id IS @expectedLease)`,
        )
        .run({
          leaseId, owner, leasedUntil, now,
          jobId: candidate.job_id,
          expectedState: candidate.state,
          expectedLease: candidate.lease_id,
        });
      if (res.changes !== 1) return undefined;

      return {
        jobId: candidate.job_id,
        payload: candidate.payload,
        attempt: candidate.attempts + 1,
        maxAttempts: candidate.max_attempts,
        leaseId,
        leasedUntil,
        owner,
      };
    });
    return tx.immediate();
  }

  heartbeat(leaseId: string, extendMs: number): boolean {
    const tx = this.d.transaction((): boolean => {
      const now = this.now();
      // 只续**仍然有效**的租约：一个已经过期的租约不得被心跳救活
      // （codex review round 3 的 P1）。
      if (!this.isLeaseValid(this.byLease(leaseId), leaseId, now)) return false;
      // 续租既要**单调**、又要**有界**：
      //   MAX(...)  —— 墙钟被 NTP 往回拨时，now+extendMs 可能小于当前 leased_until，
      //               直接赋值会缩短一个健康 worker 的租约，等时钟走回来任务就被
      //               别人抢走，凭空造出一次重复执行（round 1 的 P1）。
      //   MIN(..., ceiling) —— 反过来，墙钟向前暴跳期间落下的 leased_until 会被推到
      //               天边；只取 MAX 的话时钟回正后这条租约再也回收不回来（round 2 的 P1）。
      const res = this.d
        .prepare(
          `UPDATE job_queue
              SET leased_until = MAX(MIN(COALESCE(leased_until, 0), @ceiling), @until),
                  updated_at = @now
            WHERE lease_id = @leaseId AND state = 'leased'`,
        )
        // until 同样夹进上限：否则 MAX(..., until) 会把 leased_until 顶出天花板，
        // 造出与 claim 同款的"生来就无效"的租约。
        .run({ leaseId, until: now + Math.min(extendMs, this.maxLeaseMs), ceiling: now + this.maxLeaseMs, now });
      return res.changes === 1;
    });
    return tx.immediate();
  }

  holdsLease(leaseId: string): boolean {
    return this.isLeaseValid(this.byLease(leaseId), leaseId, this.now());
  }

  complete(leaseId: string): CommitResult {
    const tx = this.d.transaction((): CommitResult => {
      const row = this.byLease(leaseId);
      // 租约不存在 = 已被接管 / 任务已取消 / leaseId 伪造。
      if (!row) return "stale-lease";
      // 幂等提交：同一个租约第二次 complete —— 不产生任何写（updated_at 保持不变）。
      // 注意 done 的判定在有效性检查**之前**：提交已经发生过了，事后租约到期
      // 不能把一次成功的提交改判成 stale。
      if (row.state === "done") return "already-committed";
      const now = this.now();
      // 租约已过期（哪怕还没被别人接管）→ 本次执行的结论作废，不得提交。
      if (!this.isLeaseValid(row, leaseId, now)) return "stale-lease";
      // 刻意**保留** lease_id：它是"这条结果是谁提交的"的凭据，
      // 也是重复 complete 能被识别为 already-committed 而不是 stale 的唯一依据。
      this.d
        .prepare("UPDATE job_queue SET state = 'done', leased_until = NULL, updated_at = @now WHERE job_id = @jobId AND lease_id = @leaseId")
        .run({ now, jobId: row.job_id, leaseId });
      return "committed";
    });
    return tx.immediate();
  }

  fail(leaseId: string, error: string): FailureOutcome {
    const tx = this.d.transaction((): FailureOutcome => {
      const row = this.byLease(leaseId);
      const now = this.now();
      // 与 complete 同一套判据：过期租约无权对这条任务下任何判决。
      if (!this.isLeaseValid(row, leaseId, now)) return { outcome: "stale-lease" };
      const attempt = row!.attempts;
      if (attempt >= row!.max_attempts) {
        this.d
          .prepare(
            `UPDATE job_queue
                SET state = 'dead', last_error = @error, lease_id = NULL, owner = NULL,
                    leased_until = NULL, updated_at = @now
              WHERE job_id = @jobId AND lease_id = @leaseId`,
          )
          .run({ error, now, jobId: row!.job_id, leaseId });
        return { outcome: "dead-letter", attempt };
      }
      const nextRunAt = now + this.backoffFor(attempt);
      this.d
        .prepare(
          `UPDATE job_queue
              SET state = 'queued', last_error = @error, lease_id = NULL, owner = NULL,
                  leased_until = NULL, next_run_at = @nextRunAt, updated_at = @now
            WHERE job_id = @jobId AND lease_id = @leaseId`,
        )
        .run({ error, now, nextRunAt, jobId: row!.job_id, leaseId });
      return { outcome: "retry", attempt, nextRunAt };
    });
    return tx.immediate();
  }

  cancel(jobId: string): boolean {
    const tx = this.d.transaction((): boolean => {
      const now = this.now();
      // 只有未终结的条目可取消；lease_id 置空 → 在途 worker 的租约立刻作废。
      const res = this.d
        .prepare(
          `UPDATE job_queue
              SET state = 'cancelled', lease_id = NULL, owner = NULL, leased_until = NULL, updated_at = @now
            WHERE job_id = @jobId AND state IN ('queued','leased')`,
        )
        .run({ now, jobId });
      return res.changes === 1;
    });
    return tx.immediate();
  }

  recoverExpiredLeases(): number {
    const tx = this.d.transaction((): number => {
      const now = this.now();
      // 过期租约里已经打满投递次数的，没法再投，直接进死信（保留最后一次错误上下文）。
      const capped = this.d
        .prepare(
          `UPDATE job_queue
              SET state = 'dead', lease_id = NULL, owner = NULL, leased_until = NULL,
                  last_error = COALESCE(last_error, '租约过期且已达投递上限'), updated_at = @now
            WHERE state = 'leased' AND (leased_until <= @now OR leased_until > @ceiling)
              AND attempts >= max_attempts`,
        )
        .run({ now, ceiling: now + this.maxLeaseMs });
      // 其余的回到可认领 —— **不判失败**，这正是替换 failInterrupted() 的那一步。
      const requeued = this.d
        .prepare(
          `UPDATE job_queue
              SET state = 'queued', lease_id = NULL, owner = NULL, leased_until = NULL,
                  next_run_at = MIN(next_run_at, @now), updated_at = @now
            WHERE state = 'leased' AND (leased_until <= @now OR leased_until > @ceiling)`,
        )
        .run({ now, ceiling: now + this.maxLeaseMs });
      return capped.changes + requeued.changes;
    });
    return tx.immediate();
  }

  releaseOwned(owner: string): number {
    const tx = this.d.transaction((): number => {
      const now = this.now();
      const res = this.d
        .prepare(
          `UPDATE job_queue
              SET state = 'queued', lease_id = NULL, owner = NULL, leased_until = NULL,
                  next_run_at = MIN(next_run_at, @now), updated_at = @now
            WHERE state = 'leased' AND owner = @owner`,
        )
        .run({ now, owner });
      return res.changes;
    });
    return tx.immediate();
  }

  get(jobId: string): QueueEntry | undefined {
    const row = this.select(jobId);
    return row ? toEntry(row) : undefined;
  }

  stats(): QueueStats {
    const rows = this.d.prepare("SELECT state, count(*) AS c FROM job_queue GROUP BY state").all() as {
      state: QueueState; c: number;
    }[];
    const out: QueueStats = { queued: 0, leased: 0, done: 0, failed: 0, dead: 0, cancelled: 0 };
    for (const r of rows) out[r.state] = r.c;
    return out;
  }

  purgeTerminal(before: number): number {
    const placeholders = TERMINAL.map(() => "?").join(",");
    const res = this.d
      .prepare(`DELETE FROM job_queue WHERE state IN (${placeholders}) AND updated_at < ?`)
      .run(...TERMINAL, before);
    return res.changes;
  }
}

/**
 * 组合根用的工厂：复用 JobStorage 的同一个 SQLite 连接（单写者约束），
 * 返回值刻意窄化为 QueueAdapter 端口 —— 业务代码看不到任何 SQLite 细节。
 * 与 providers/search/sqlite-corpus.ts 的 createSqliteCorpus 同一形状。
 */
export function createSqliteQueue(storage: SqliteJobStorage, opts: SqliteQueueOptions = {}): QueueAdapter {
  return new SqliteQueue(storage.raw, opts);
}
