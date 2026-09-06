import { serve } from "@hono/node-server";
import { hostname } from "node:os";
import { readFileSync } from "node:fs";
import { assertRuntime, EX_CONFIG } from "./abi-check";
import { isBridgeExpired, loadBridgeExpiry } from "./bridge-expiry";
import { loadConfig } from "./config";
import { Db } from "./db";
import { runJob } from "./pipeline/run";
import { PostgresResearchBackend } from "./postgres/backend";
import { buildLlm, buildSearch } from "./providers/router";
import { buildFinanceResearchPair } from './providers/finance-research-pair';
import type { CorpusSearchLike } from "./providers/search/corpus-port";
import { createSqliteCorpus, ResearchStoreProvider } from "./providers/search/sqlite-corpus";
import { fencedStorage } from "./queue/fenced-storage";
import type { EnqueueOutcome, QueueAdapterLike } from "./queue/port";
import { reconcileOrphanJobs } from "./queue/reconcile";
import { createSqliteQueue } from "./queue/sqlite-queue";
import { QueueWorkerPool } from "./queue/worker";
import { createApp } from "./routes";
import { installGracefulShutdown } from "./shutdown";
import { initOrExit, initOrExitAsync } from "./startup";
import type { JobRow, JobStorageLike } from "./storage/port";

assertRuntime();

async function main(): Promise<void> {
  const config = initOrExit("config", () => loadConfig());
  const bridgeExpiry = initOrExit("bridge-expiry", () => loadBridgeExpiry());

  let db: JobStorageLike;
  let queue: QueueAdapterLike;
  let researchStore: CorpusSearchLike;
  let recovered: number;
  let reconciled: { adopted: string[]; skipped: number };
  let fencedForLease: (leaseId: string) => JobStorageLike;
  let submit:
    | ((input: {
        taskType: string;
        title: string;
        inputJson: string;
        ownerId: string | null;
        idempotencyKey?: string;
      }) => Promise<{ job: JobRow; deduplicated: boolean }>)
    | undefined;
  let enqueue:
    | ((jobId: string, idempotencyKey?: string) => EnqueueOutcome)
    | undefined;
  let cancel: (jobId: string) => boolean | Promise<boolean>;
  let postgresBackend: PostgresResearchBackend | undefined;

  if (config.storageBackend === "postgres") {
    postgresBackend = new PostgresResearchBackend({
      connectionString: config.databaseUrl!,
      poolMax: config.databasePoolMax,
      ca: config.databaseCaPath ? readFileSync(config.databaseCaPath, "utf8") : undefined,
      defaultMaxAttempts: config.jobMaxAttempts,
      backoffBaseMs: config.jobBackoffBaseMs,
      backoffMaxMs: config.jobBackoffMaxMs,
      maxLeaseMs: config.jobMaxLeaseMs,
    });
    await initOrExitAsync("postgres", () => postgresBackend!.health());
    db = postgresBackend.storage;
    queue = postgresBackend.queue;
    researchStore = postgresBackend.corpus;
    recovered = await initOrExitAsync("queue-recovery", () => postgresBackend!.queue.recoverExpiredLeases());
    reconciled = await initOrExitAsync("queue-reconcile", () =>
      postgresBackend!.reconcileOrphans(config.jobReconcileMaxAdopt),
    );
    fencedForLease = (leaseId) => postgresBackend!.fencedStorage(leaseId);
    submit = (input) => postgresBackend!.submit(input);
    cancel = (jobId) => postgresBackend!.cancel(jobId);
  } else {
    const sqliteDb = initOrExit("sqlite", () => new Db(config.dbPath));
    const sqliteQueue = initOrExit("queue", () =>
      createSqliteQueue(sqliteDb, {
        defaultMaxAttempts: config.jobMaxAttempts,
        backoffBaseMs: config.jobBackoffBaseMs,
        backoffMaxMs: config.jobBackoffMaxMs,
        maxLeaseMs: config.jobMaxLeaseMs,
      }),
    );
    db = sqliteDb;
    queue = sqliteQueue;
    researchStore = initOrExit("corpus", () => createSqliteCorpus(sqliteDb));
    recovered = initOrExit("queue-recovery", () => sqliteQueue.recoverExpiredLeases());
    reconciled = initOrExit("queue-reconcile", () =>
      reconcileOrphanJobs(sqliteDb, sqliteQueue, { maxAdopt: config.jobReconcileMaxAdopt }),
    );
    fencedForLease = (leaseId) => fencedStorage(sqliteDb, sqliteQueue, leaseId);
    enqueue = (jobId, idempotencyKey) => {
      const job = sqliteDb.getJob(jobId);
      return sqliteQueue.enqueue({ jobId, payload: job?.input_json ?? "{}", idempotencyKey });
    };
    cancel = (jobId) => sqliteDb.transaction(() => {
      const cancelled = sqliteQueue.cancel(jobId);
      if (cancelled) sqliteDb.updateJob(jobId, { status: "cancelled", stage: null, error: null });
      return cancelled;
    });
  }

  if (reconciled.skipped > 0) {
    console.error(
      `[queue] ${reconciled.skipped} orphan job(s) exceeded this boot's adoption cap (${config.jobReconcileMaxAdopt}) — left untouched, will be adopted on a later boot`,
    );
  }

  const { primary, verifier, search, financeResearch } = initOrExit("providers", () => {
    const primary = buildLlm(config.primary);
    const verifier = buildLlm(config.verifier);
    const search = buildSearch(config.search, {
      store: new ResearchStoreProvider(researchStore),
      sink: (query, results) => researchStore.ingest(results, query),
    });
    const financeResearch = buildFinanceResearchPair(config.financeResearch);
    return { primary, verifier, search, financeResearch };
  });

  const instanceId = `${hostname()}#${process.pid}`;
  const pool = new QueueWorkerPool({
    queue,
    owner: instanceId,
    concurrency: config.jobConcurrency,
    leaseMs: config.jobLeaseMs,
    run: async (lease, signal) => {
      await runJob(lease.jobId, {
        db: fencedForLease(lease.leaseId),
        primary,
        verifier,
        financeResearch,
        search,
        jobTimeoutMs: config.jobTimeoutMs,
        abort: signal,
      });
      const job = await db.getJob(lease.jobId);
      if (job?.status === "done") return { status: "done" };
      return { status: "failed", error: job?.error ?? "任务未完成且未记录错误" };
    },
    onRetry: async (lease) => {
      await db.updateJob(lease.jobId, { status: "queued", stage: null, error: null });
    },
    onStale: (lease) => {
      console.error(`[queue] stale lease on ${lease.jobId} — result discarded (at-least-once)`);
    },
    onDeadLetter: async (lease, error) => {
      await db.updateJob(lease.jobId, { status: "failed", error });
    },
    onError: (error, context) =>
      console.error(`[queue] ${context}: ${error instanceof Error ? error.message : String(error)}`),
  });
  pool.start();

  let isReady = false;
  const app = createApp({
    db,
    ...(submit ? { submit } : { enqueue: (jobId: string, key?: string) => {
      const outcome = enqueue!(jobId, key);
      if (!outcome.deduplicated) pool.notify();
      return outcome;
    } }),
    cancel,
    queueStatus: (jobId) => queue.get(jobId),
    apiKey: config.backendApiKey,
    primary,
    search,
    ready: () => isReady,
    bridgeExpired: () => config.storageBackend === "sqlite" && isBridgeExpired(bridgeExpiry, new Date()),
  });

  const server = serve({ fetch: app.fetch, port: config.port });
  isReady = true;
  installGracefulShutdown({
    server,
    onDraining: async () => {
      isReady = false;
      await pool.drain(config.jobDrainGraceMs);
    },
  });

  console.log(
    `research-backend :${config.port} · storage=${config.storageBackend} · primary=${primary.name}/${config.primary.model} · verifier=${verifier.name}/${config.verifier.model} · search=${search?.name ?? "none"} · concurrency=${config.jobConcurrency} · corpus=${await researchStore.count()} · queue=${JSON.stringify(await queue.stats())} recovered=${recovered} adopted=${reconciled.adopted.length} deferred=${reconciled.skipped} instance=${instanceId}`,
  );
}

void main().catch((error) => {
  console.error(`[startup] FATAL main init failed: ${error instanceof Error ? error.message : String(error)} (exit ${EX_CONFIG})`);
  process.exit(EX_CONFIG);
});
