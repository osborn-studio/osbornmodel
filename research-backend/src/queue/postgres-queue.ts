import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { asEpochMs, isPgUniqueViolation, withPgTransaction, type PgExecutor } from "../postgres/client";
import {
  IdempotencyConflictError,
  PayloadConflictError,
  type AsyncQueueAdapter,
  type CommitResult,
  type EnqueueInput,
  type EnqueueOutcome,
  type FailureOutcome,
  type Lease,
  type QueueEntry,
  type QueueState,
  type QueueStats,
} from "./port";

export interface PostgresQueueOptions {
  defaultMaxAttempts?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  maxLeaseMs?: number;
}

interface PgQueueRow {
  job_id: string;
  payload: string;
  idempotency_key: string | null;
  state: QueueState;
  attempts: number;
  max_attempts: number;
  next_run_at: string | number | bigint;
  lease_id: string | null;
  owner: string | null;
  leased_until: string | number | bigint | null;
  last_error: string | null;
  created_at: string | number | bigint;
  updated_at: string | number | bigint;
}

const toEntry = (row: PgQueueRow): QueueEntry => ({
  jobId: row.job_id,
  payload: row.payload,
  state: row.state,
  attempts: row.attempts,
  maxAttempts: row.max_attempts,
  nextRunAt: asEpochMs(row.next_run_at)!,
  leaseId: row.lease_id,
  owner: row.owner,
  leasedUntil: asEpochMs(row.leased_until),
  lastError: row.last_error,
  idempotencyKey: row.idempotency_key,
  createdAt: asEpochMs(row.created_at)!,
  updatedAt: asEpochMs(row.updated_at)!,
});

const DB_NOW = "floor(extract(epoch from clock_timestamp()) * 1000)::bigint";
const TERMINAL: QueueState[] = ["done", "failed", "dead", "cancelled"];

export class PostgresQueue implements AsyncQueueAdapter {
  private readonly defaultMaxAttempts: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly maxLeaseMs: number;

  constructor(private readonly pool: Pool, opts: PostgresQueueOptions = {}) {
    this.defaultMaxAttempts = Math.max(1, opts.defaultMaxAttempts ?? 3);
    this.backoffBaseMs = Math.max(0, opts.backoffBaseMs ?? 1_000);
    this.backoffMaxMs = Math.max(this.backoffBaseMs, opts.backoffMaxMs ?? 60_000);
    this.maxLeaseMs = Math.max(1_000, opts.maxLeaseMs ?? 15 * 60_000);
  }

  private backoffFor(attempt: number): number {
    return Math.min(this.backoffBaseMs * 2 ** Math.max(0, attempt - 1), this.backoffMaxMs);
  }

  async getUsing(db: PgExecutor, jobId: string, forUpdate = false): Promise<QueueEntry | undefined> {
    const result = await db.query<PgQueueRow>(
      `SELECT * FROM research.job_queue WHERE job_id=$1${forUpdate ? " FOR UPDATE" : ""}`,
      [jobId],
    );
    return result.rows[0] ? toEntry(result.rows[0]) : undefined;
  }

  private async byKeyUsing(db: PgExecutor, key: string, forUpdate = false): Promise<QueueEntry | undefined> {
    const result = await db.query<PgQueueRow>(
      `SELECT * FROM research.job_queue WHERE idempotency_key=$1${forUpdate ? " FOR UPDATE" : ""}`,
      [key],
    );
    return result.rows[0] ? toEntry(result.rows[0]) : undefined;
  }

  private validateReplay(existing: QueueEntry, input: EnqueueInput): EnqueueOutcome {
    if (existing.payload !== input.payload) throw new PayloadConflictError(input.jobId);
    if (input.idempotencyKey !== undefined && input.idempotencyKey !== existing.idempotencyKey) {
      throw new IdempotencyConflictError(
        input.idempotencyKey,
        existing.jobId,
        existing.idempotencyKey === null
          ? "该任务入队时没有绑定幂等键，不接受事后绑定"
          : `该任务已绑定另一个幂等键 "${existing.idempotencyKey}"`,
      );
    }
    return { jobId: existing.jobId, deduplicated: true };
  }

  async enqueueUsing(db: PgExecutor, input: EnqueueInput): Promise<EnqueueOutcome> {
    const same = await this.getUsing(db, input.jobId, true);
    if (same) return this.validateReplay(same, input);

    if (input.idempotencyKey !== undefined) {
      const keyed = await this.byKeyUsing(db, input.idempotencyKey, true);
      if (keyed) {
        if (keyed.payload === input.payload) return { jobId: keyed.jobId, deduplicated: true };
        throw new IdempotencyConflictError(input.idempotencyKey, keyed.jobId, "载荷与既有任务不同");
      }
    }

    const nowResult = await db.query<{ now: string | number | bigint }>(`SELECT ${DB_NOW} AS now`);
    const now = asEpochMs(nowResult.rows[0]!.now)!;
    await db.query(
      `INSERT INTO research.job_queue
       (job_id,payload,idempotency_key,state,attempts,max_attempts,next_run_at,
        lease_id,owner,leased_until,last_error,created_at,updated_at)
       VALUES ($1,$2,$3,'queued',0,$4,$5,NULL,NULL,NULL,NULL,$6,$6)`,
      [
        input.jobId,
        input.payload,
        input.idempotencyKey ?? null,
        Math.max(1, input.maxAttempts ?? this.defaultMaxAttempts),
        input.runAt ?? now,
        now,
      ],
    );
    return { jobId: input.jobId, deduplicated: false };
  }

  async enqueue(input: EnqueueInput): Promise<EnqueueOutcome> {
    try {
      return await withPgTransaction(this.pool, (client) => this.enqueueUsing(client, input));
    } catch (error) {
      if (!isPgUniqueViolation(error)) throw error;
      const same = await this.getUsing(this.pool, input.jobId);
      if (same) return this.validateReplay(same, input);
      if (input.idempotencyKey !== undefined) {
        const keyed = await this.byKeyUsing(this.pool, input.idempotencyKey);
        if (keyed?.payload === input.payload) return { jobId: keyed.jobId, deduplicated: true };
        if (keyed) throw new IdempotencyConflictError(input.idempotencyKey, keyed.jobId, "载荷与既有任务不同");
      }
      throw error;
    }
  }

  async claim(owner: string, leaseMs: number): Promise<Lease | undefined> {
    const leaseId = randomUUID();
    const boundedLeaseMs = Math.min(Math.max(1_000, leaseMs), this.maxLeaseMs);
    const result = await this.pool.query<PgQueueRow>(
      `WITH clock AS (SELECT ${DB_NOW} AS now), capped AS (
         UPDATE research.job_queue q
         SET state='dead',lease_id=NULL,owner=NULL,leased_until=NULL,
             last_error=coalesce(q.last_error,'租约过期且已达投递上限'),updated_at=clock.now
         FROM clock
         WHERE q.state='leased'
           AND (q.leased_until <= clock.now OR q.leased_until > clock.now + $1::bigint)
           AND q.attempts >= q.max_attempts
         RETURNING q.job_id
       ), candidate AS (
         SELECT q.job_id
         FROM research.job_queue q, clock
         WHERE q.attempts < q.max_attempts
           AND ((q.state='queued' AND q.next_run_at <= clock.now)
             OR (q.state='leased' AND q.leased_until <= clock.now)
             OR (q.state='leased' AND q.leased_until > clock.now + $1::bigint))
         ORDER BY q.next_run_at ASC, q.created_at ASC, q.job_id ASC
         FOR UPDATE OF q SKIP LOCKED
         LIMIT 1
       )
       UPDATE research.job_queue q
       SET state='leased', lease_id=$2, owner=$3,
           leased_until=clock.now + $4::bigint,
           attempts=q.attempts+1, updated_at=clock.now
       FROM candidate, clock
       WHERE q.job_id=candidate.job_id
       RETURNING q.*`,
      [this.maxLeaseMs, leaseId, owner, boundedLeaseMs],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    const entry = toEntry(row);
    return {
      jobId: entry.jobId,
      payload: entry.payload,
      attempt: entry.attempts,
      maxAttempts: entry.maxAttempts,
      leaseId: entry.leaseId!,
      leasedUntil: entry.leasedUntil!,
      owner: entry.owner!,
    };
  }

  async heartbeat(leaseId: string, extendMs: number): Promise<boolean> {
    const bounded = Math.min(Math.max(1, extendMs), this.maxLeaseMs);
    const result = await this.pool.query(
      `WITH clock AS (SELECT ${DB_NOW} AS now)
       UPDATE research.job_queue q
       SET leased_until=greatest(least(q.leased_until, clock.now + $2::bigint), clock.now + $3::bigint),
           updated_at=clock.now
       FROM clock
       WHERE q.lease_id=$1 AND q.state='leased'
         AND q.leased_until > clock.now
         AND q.leased_until <= clock.now + $2::bigint`,
      [leaseId, this.maxLeaseMs, bounded],
    );
    return result.rowCount === 1;
  }

  async holdsLeaseUsing(db: PgExecutor, leaseId: string, forUpdate = false): Promise<boolean> {
    const result = await db.query(
      `SELECT 1 FROM research.job_queue
       WHERE lease_id=$1 AND state='leased'
         AND leased_until > ${DB_NOW}
         AND leased_until <= ${DB_NOW} + $2::bigint${forUpdate ? " FOR UPDATE" : ""}`,
      [leaseId, this.maxLeaseMs],
    );
    return result.rowCount === 1;
  }

  async holdsLease(leaseId: string): Promise<boolean> {
    return this.holdsLeaseUsing(this.pool, leaseId);
  }

  async complete(leaseId: string): Promise<CommitResult> {
    return withPgTransaction(this.pool, async (client) => {
      const result = await client.query<PgQueueRow>(
        "SELECT * FROM research.job_queue WHERE lease_id=$1 FOR UPDATE",
        [leaseId],
      );
      const row = result.rows[0];
      if (!row) return "stale-lease";
      if (row.state === "done") return "already-committed";
      if (!(await this.holdsLeaseUsing(client, leaseId))) return "stale-lease";
      await client.query(
        `UPDATE research.job_queue SET state='done', leased_until=NULL, updated_at=${DB_NOW}
         WHERE lease_id=$1 AND state='leased'`,
        [leaseId],
      );
      return "committed";
    });
  }

  async fail(leaseId: string, error: string): Promise<FailureOutcome> {
    return withPgTransaction(this.pool, async (client) => {
      const result = await client.query<PgQueueRow>(
        "SELECT * FROM research.job_queue WHERE lease_id=$1 FOR UPDATE",
        [leaseId],
      );
      const row = result.rows[0];
      if (!row || !(await this.holdsLeaseUsing(client, leaseId))) return { outcome: "stale-lease" };
      const entry = toEntry(row);
      const nowResult = await client.query<{ now: string | number | bigint }>(`SELECT ${DB_NOW} AS now`);
      const now = asEpochMs(nowResult.rows[0]!.now)!;
      if (entry.attempts >= entry.maxAttempts) {
        await client.query(
          `UPDATE research.job_queue SET state='dead',last_error=$2,lease_id=NULL,owner=NULL,
           leased_until=NULL,updated_at=$3 WHERE lease_id=$1`,
          [leaseId, error, now],
        );
        return { outcome: "dead-letter", attempt: entry.attempts };
      }
      const nextRunAt = now + this.backoffFor(entry.attempts);
      await client.query(
        `UPDATE research.job_queue SET state='queued',last_error=$2,lease_id=NULL,owner=NULL,
         leased_until=NULL,next_run_at=$3,updated_at=$4 WHERE lease_id=$1`,
        [leaseId, error, nextRunAt, now],
      );
      return { outcome: "retry", attempt: entry.attempts, nextRunAt };
    });
  }

  async cancelUsing(db: PgExecutor, jobId: string): Promise<boolean> {
    const result = await db.query(
      `UPDATE research.job_queue
       SET state='cancelled',lease_id=NULL,owner=NULL,leased_until=NULL,updated_at=${DB_NOW}
       WHERE job_id=$1 AND state IN ('queued','leased')`,
      [jobId],
    );
    return result.rowCount === 1;
  }

  async cancel(jobId: string): Promise<boolean> {
    return this.cancelUsing(this.pool, jobId);
  }

  async recoverExpiredLeases(): Promise<number> {
    return withPgTransaction(this.pool, async (client) => {
      const capped = await client.query(
        `UPDATE research.job_queue
         SET state='dead',lease_id=NULL,owner=NULL,leased_until=NULL,
             last_error=coalesce(last_error,'租约过期且已达投递上限'),updated_at=${DB_NOW}
         WHERE state='leased'
           AND (leased_until <= ${DB_NOW} OR leased_until > ${DB_NOW} + $1::bigint)
           AND attempts >= max_attempts`,
        [this.maxLeaseMs],
      );
      const queued = await client.query(
        `UPDATE research.job_queue
         SET state='queued',lease_id=NULL,owner=NULL,leased_until=NULL,
             next_run_at=least(next_run_at,${DB_NOW}),updated_at=${DB_NOW}
         WHERE state='leased'
           AND (leased_until <= ${DB_NOW} OR leased_until > ${DB_NOW} + $1::bigint)`,
        [this.maxLeaseMs],
      );
      return (capped.rowCount ?? 0) + (queued.rowCount ?? 0);
    });
  }

  async releaseOwned(owner: string): Promise<number> {
    const result = await this.pool.query(
      `UPDATE research.job_queue
       SET state='queued',lease_id=NULL,owner=NULL,leased_until=NULL,
           next_run_at=least(next_run_at,${DB_NOW}),updated_at=${DB_NOW}
       WHERE state='leased' AND owner=$1`,
      [owner],
    );
    return result.rowCount ?? 0;
  }

  async get(jobId: string): Promise<QueueEntry | undefined> {
    return this.getUsing(this.pool, jobId);
  }

  async stats(): Promise<QueueStats> {
    const rows = await this.pool.query<{ state: QueueState; c: string | number }>(
      "SELECT state,count(*) AS c FROM research.job_queue GROUP BY state",
    );
    const out: QueueStats = { queued: 0, leased: 0, done: 0, failed: 0, dead: 0, cancelled: 0 };
    for (const row of rows.rows) out[row.state] = Number(row.c);
    return out;
  }

  async purgeTerminal(before: number): Promise<number> {
    const result = await this.pool.query(
      "DELETE FROM research.job_queue WHERE state=ANY($1::text[]) AND updated_at < $2",
      [TERMINAL, before],
    );
    return result.rowCount ?? 0;
  }

  /** Exposes the transaction helper only to the PostgreSQL composition root. */
  withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return withPgTransaction(this.pool, fn);
  }
}
