#!/usr/bin/env tsx
/** RM-3B gate 6: exercise the production queue adapter for at least two hours. */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PostgresResearchBackend } from "../../src/postgres/backend";

const TWO_HOURS_MS = 2 * 60 * 60 * 1_000;
const DEFAULT_CYCLE_PAUSE_MS = 5_000;
const EXPECTED_HOST = "aws-0-ap-southeast-1.pooler.supabase.com";
const EXPECTED_USER = "osbornmodel_runtime.xwawomhbenqjexuqiniv";
const PROJECT_REF = "xwawomhbenqjexuqiniv";
const PROGRESS_PATH = "/tmp/osbornmodel-rm3b-sustain-progress.json";
const EVIDENCE_PATH = resolve("../docs/evidence/rm3/2026-08-03-supavisor-2h-sustain.json");

type Verdict = "RUNNING" | "PASS" | "FAIL";

interface Progress {
  verdict: Verdict;
  startedAtUtc: string;
  updatedAtUtc: string;
  finishedAtUtc?: string;
  targetDurationMs: number;
  elapsedMs: number;
  cycles: number;
  submitted: number;
  completed: number;
  cancelled: number;
  retried: number;
  reconnects: number;
  duplicates: number;
  errors: string[];
  latencyMs: { samples: number; p50: number; p95: number; max: number };
}

const sleep = (ms: number) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function validateTarget(connectionString: string): void {
  const target = new URL(connectionString);
  if (
    target.protocol !== "postgresql:" ||
    target.hostname !== EXPECTED_HOST ||
    target.port !== "6543" ||
    decodeURIComponent(target.username) !== EXPECTED_USER ||
    target.pathname !== "/postgres" ||
    [...target.searchParams].length !== 0
  ) {
    throw new Error("refusing target: expected the approved RM-3B runtime transaction-pooler endpoint");
  }
}

function safeError(error: unknown): string {
  const candidate = error as { code?: string; message?: string };
  return `${candidate.code ? `[${candidate.code}] ` : ""}${candidate.message ?? String(error)}`
    .split("\n")[0]
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[database-url-redacted]");
}

function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))]!;
}

function snapshot(
  verdict: Verdict,
  startedAt: number,
  targetDurationMs: number,
  counters: Omit<Progress, "verdict" | "startedAtUtc" | "updatedAtUtc" | "finishedAtUtc" | "targetDurationMs" | "elapsedMs" | "latencyMs">,
  latencies: number[],
): Progress {
  const now = Date.now();
  return {
    verdict,
    startedAtUtc: new Date(startedAt).toISOString(),
    updatedAtUtc: new Date(now).toISOString(),
    ...(verdict === "RUNNING" ? {} : { finishedAtUtc: new Date(now).toISOString() }),
    targetDurationMs,
    elapsedMs: now - startedAt,
    ...counters,
    latencyMs: {
      samples: latencies.length,
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      max: latencies.length ? Math.max(...latencies) : 0,
    },
  };
}

function writeProgress(progress: Progress, final = false): void {
  writeFileSync(PROGRESS_PATH, `${JSON.stringify(progress, null, 2)}\n`, { mode: 0o600 });
  if (final) writeFileSync(EVIDENCE_PATH, `${JSON.stringify(progress, null, 2)}\n`, { mode: 0o644 });
}

async function main(): Promise<void> {
  const connectionString = required("RM3_SUPAVISOR_RUNTIME_URL");
  validateTarget(connectionString);
  const ca = readFileSync(required("RM3_SUPAVISOR_CA_PATH"), "utf8");
  const requestedDuration = Number(process.env.RM3_SUSTAIN_DURATION_MS ?? TWO_HOURS_MS);
  const allowShort = process.env.RM3_SUSTAIN_ALLOW_SHORT === "1";
  if (!Number.isSafeInteger(requestedDuration) || requestedDuration <= 0) throw new Error("invalid duration");
  if (!allowShort && requestedDuration < TWO_HOURS_MS) throw new Error("production sustain gate cannot be shorter than two hours");

  const backend = new PostgresResearchBackend({
    connectionString,
    ca,
    poolMax: 6,
    applicationName: "osbornmodel-rm3b-sustain",
    defaultMaxAttempts: 3,
    backoffBaseMs: 100,
    backoffMaxMs: 500,
    maxLeaseMs: 30_000,
  });
  backend.pool.on("error", () => undefined);
  backend.pool.on("connect", (client) => client.on("error", () => undefined));

  const startedAt = Date.now();
  const testJobIds = new Set<string>();
  const completedIds = new Set<string>();
  const latencies: number[] = [];
  const counters = {
    cycles: 0,
    submitted: 0,
    completed: 0,
    cancelled: 0,
    retried: 0,
    reconnects: 0,
    duplicates: 0,
    errors: [] as string[],
  };

  const emit = (verdict: Verdict, final = false) => {
    const progress = snapshot(verdict, startedAt, requestedDuration, counters, latencies);
    writeProgress(progress, final && !allowShort);
    console.log(JSON.stringify({ verdict, elapsedMs: progress.elapsedMs, cycles: counters.cycles, submitted: counters.submitted, completed: counters.completed, cancelled: counters.cancelled, retried: counters.retried, reconnects: counters.reconnects, errors: counters.errors.length, p95Ms: progress.latencyMs.p95 }));
  };

  let failure: unknown;
  try {
    await backend.health();
    while (Date.now() - startedAt < requestedDuration) {
      counters.cycles += 1;
      const cycleStartedAt = Date.now();
      const batch = await Promise.all(
        Array.from({ length: 6 }, async (_unused, index) => {
          const key = `rm3-sustain-${startedAt}-${counters.cycles}-${index}`;
          const result = await backend.submit({
            taskType: "rm3-sustain",
            title: "RM-3B Supavisor sustained gate",
            inputJson: JSON.stringify({ gate: "rm3-sustain", cycle: counters.cycles, index }),
            ownerId: null,
            idempotencyKey: key,
          });
          if (result.deduplicated) counters.duplicates += 1;
          testJobIds.add(result.job.id);
          return result.job.id;
        }),
      );
      counters.submitted += batch.length;

      if (counters.cycles % 7 === 0) {
        const cancelledId = batch.pop()!;
        if (!(await backend.cancel(cancelledId))) throw new Error(`failed to cancel own gate job ${cancelledId}`);
        counters.cancelled += 1;
      }

      let retryInjected = false;
      const worker = async (workerId: string) => {
        for (;;) {
          const lease = await backend.queue.claim(workerId, 10_000);
          if (!lease) return;
          if (!testJobIds.has(lease.jobId)) throw new Error("claimed a queue row outside the sustained-gate allowlist");
          if (completedIds.has(lease.jobId)) counters.duplicates += 1;
          if (!retryInjected && counters.cycles % 5 === 0) {
            retryInjected = true;
            const failed = await backend.queue.fail(lease.leaseId, "intentional RM-3B sustained retry probe");
            if (failed.outcome !== "retry") throw new Error(`retry probe returned ${failed.outcome}`);
            counters.retried += 1;
            continue;
          }
          if (!(await backend.queue.heartbeat(lease.leaseId, 10_000))) throw new Error("heartbeat rejected for live lease");
          if ((await backend.queue.complete(lease.leaseId)) !== "committed") throw new Error("queue completion was not committed");
          completedIds.add(lease.jobId);
          counters.completed += 1;
        }
      };
      await Promise.all([worker("rm3-sustain-w1"), worker("rm3-sustain-w2"), worker("rm3-sustain-w3")]);
      if (retryInjected) {
        await sleep(600);
        await Promise.all([worker("rm3-sustain-w1"), worker("rm3-sustain-w2"), worker("rm3-sustain-w3")]);
      }

      if (counters.cycles % 10 === 0) {
        const client = await backend.pool.connect();
        client.release(new Error("intentional RM-3B sustained reconnect probe"));
        await backend.health();
        counters.reconnects += 1;
      }

      latencies.push(Date.now() - cycleStartedAt);
      if (counters.cycles === 1 || counters.cycles % 10 === 0) emit("RUNNING");
      await sleep(DEFAULT_CYCLE_PAUSE_MS);
    }

    if (counters.duplicates !== 0) throw new Error(`duplicate processing detected: ${counters.duplicates}`);
    if (Date.now() - startedAt < TWO_HOURS_MS && !allowShort) throw new Error("two-hour minimum not reached");
  } catch (error) {
    failure = error;
    counters.errors.push(safeError(error));
  } finally {
    if (testJobIds.size > 0) {
      await backend.pool.query("DELETE FROM research.jobs WHERE id = ANY($1::uuid[])", [[...testJobIds]]).catch((error) => {
        counters.errors.push(`cleanup: ${safeError(error)}`);
      });
      await backend.pool.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM research.jobs WHERE id = ANY($1::uuid[])",
        [[...testJobIds]],
      ).then((result) => {
        if (result.rows[0]?.count !== "0") counters.errors.push("cleanup: sustained-gate rows remain after cleanup");
      }).catch((error) => {
        counters.errors.push(`cleanup verification: ${safeError(error)}`);
      });
    }
    emit(failure === undefined && counters.errors.length === 0 ? "PASS" : "FAIL", true);
    await backend.close().catch(() => undefined);
  }
  if (failure !== undefined) throw failure;
  if (counters.errors.length > 0) throw new Error(counters.errors[0]);
}

main().catch((error) => {
  console.error(safeError(error));
  process.exit(1);
});
