#!/usr/bin/env tsx
/**
 * ADR-RM-006 · DELIVERABLE 3 — durable-queue compatibility, MEASURED not inferred.
 *
 * ADR-RM-005 asserted from documentation that pooler transaction mode breaks pg-boss and
 * Graphile Worker. This harness replaces that inference with measurement.
 *
 * Three endpoints, all local, all pinned by image digest:
 *   direct  — PostgreSQL 16.10 container, no pooler
 *   session — PgBouncer 1.24.1 in pool_mode=session  (control: should behave like direct)
 *   txn     — PgBouncer 1.24.1 in pool_mode=transaction (the mode under test)
 *
 * Two layers of evidence:
 *   1. PRIMITIVE probes  — LISTEN/NOTIFY, session advisory locks, named prepared statements,
 *      temp tables, session SET, transaction-scoped advisory locks, FOR UPDATE SKIP LOCKED.
 *      These are the primitives the queue libraries are built on.
 *   2. LIBRARY probes    — pg-boss, Graphile Worker, and a hand-rolled FOR UPDATE SKIP LOCKED
 *      queue: actually start, enqueue, and consume a job on each endpoint.
 *
 * HONESTY NOTE recorded in the output: PgBouncer transaction mode is the reference
 * implementation of transaction pooling and is exactly what Supabase's "Dedicated Pooler"
 * runs, but it is NOT Supavisor. Supavisor is a separate Elixir implementation; anything
 * measured here is evidence about transaction-pooling SEMANTICS, not about Supavisor's code.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../..");
const OUT = resolve(REPO, "docs/evidence/rm3/queue-compat.json");

const ENDPOINTS = {
  direct: "postgres://postgres:rm3evidence@127.0.0.1:55432/rm3",
  session: "postgres://postgres:rm3evidence@127.0.0.1:56433/rm3",
  txn: "postgres://postgres:rm3evidence@127.0.0.1:56432/rm3",
  txn_pool2: "postgres://postgres:rm3evidence@127.0.0.1:56434/rm3",
} as const;
type EndpointName = keyof typeof ENDPOINTS;

for (const url of Object.values(ENDPOINTS)) {
  if (!/@127\.0\.0\.1:/.test(url)) throw new Error("refusing to run against a non-local database");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withTimeout<T>(label: string, ms: number, fn: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_res, rej) => {
        timer = setTimeout(() => rej(new Error(`TIMEOUT after ${ms}ms: ${label}`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Every client gets an error handler: a pooler-side disconnect must be recorded, never fatal. */
function newClient(url: string): pg.Client {
  const c = new pg.Client({ connectionString: url });
  c.on("error", () => {
    /* recorded through probe outcomes; an unhandled 'error' event would abort the whole run */
  });
  return c;
}

function errMsg(err: unknown): string {
  const e = err as { message?: string; code?: string };
  return `${e.code ? `[${e.code}] ` : ""}${(e.message ?? String(err)).split("\n")[0]}`;
}

// ---------------------------------------------------------------------------
// LAYER 1 — primitive probes
// ---------------------------------------------------------------------------

interface ProbeResult {
  probe: string;
  outcome: "works" | "errors" | "silent-misbehaviour" | "inconclusive";
  detail: string;
}

async function probeListenNotify(url: string): Promise<ProbeResult> {
  const listener = newClient(url);
  const notifier = newClient(url);
  let received: string | null = null;
  try {
    await listener.connect();
    await notifier.connect();
    listener.on("notification", (msg) => {
      received = msg.payload ?? "(empty)";
    });
    await listener.query("LISTEN rm3_channel");
    await sleep(300);
    await notifier.query("NOTIFY rm3_channel, 'hello'");
    await sleep(1500);
    if (received) return { probe: "LISTEN/NOTIFY", outcome: "works", detail: `notification delivered: ${received}` };
    return {
      probe: "LISTEN/NOTIFY",
      outcome: "silent-misbehaviour",
      detail:
        "LISTEN and NOTIFY both returned success, but the notification was NEVER delivered within 1.5s. " +
        "No error was raised — the subscription is silently dead.",
    };
  } catch (err) {
    return { probe: "LISTEN/NOTIFY", outcome: "errors", detail: errMsg(err) };
  } finally {
    await listener.end().catch(() => {});
    await notifier.end().catch(() => {});
  }
}

async function probeSessionAdvisoryLock(url: string): Promise<ProbeResult> {
  const a = newClient(url);
  const b = newClient(url);
  const key = 987654321;
  try {
    await a.connect();
    await b.connect();
    await a.query("SELECT pg_advisory_lock($1)", [key]);
    const { rows } = await b.query<{ got: boolean }>("SELECT pg_try_advisory_lock($1) AS got", [key]);
    const bGotIt = rows[0].got;
    if (!bGotIt) {
      await b.query("SELECT 1");
      return {
        probe: "session-level advisory lock (pg_advisory_lock)",
        outcome: "works",
        detail: "connection A held the lock; connection B's pg_try_advisory_lock correctly returned false (mutual exclusion holds)",
      };
    }
    return {
      probe: "session-level advisory lock (pg_advisory_lock)",
      outcome: "silent-misbehaviour",
      detail:
        "connection A took pg_advisory_lock and connection B's pg_try_advisory_lock ALSO returned true — " +
        "two clients believe they hold the same exclusive lock. No error was raised. " +
        "Under transaction pooling the two logical clients can land on the same physical backend " +
        "(a backend can re-acquire its own session lock) or on different ones with the lock orphaned; " +
        "either way the mutual-exclusion guarantee the lock exists to provide is gone.",
    };
  } catch (err) {
    return { probe: "session-level advisory lock (pg_advisory_lock)", outcome: "errors", detail: errMsg(err) };
  } finally {
    await a.end().catch(() => {});
    await b.end().catch(() => {});
  }
}

async function probeXactAdvisoryLock(url: string): Promise<ProbeResult> {
  const a = newClient(url);
  const b = newClient(url);
  const key = 987654322;
  try {
    await a.connect();
    await b.connect();
    await a.query("BEGIN");
    await a.query("SELECT pg_advisory_xact_lock($1)", [key]);
    await b.query("BEGIN");
    const { rows } = await b.query<{ got: boolean }>("SELECT pg_try_advisory_xact_lock($1) AS got", [key]);
    const bGotIt = rows[0].got;
    await a.query("COMMIT");
    await b.query("COMMIT").catch(() => {});
    return {
      probe: "transaction-scoped advisory lock (pg_advisory_xact_lock)",
      outcome: bGotIt ? "silent-misbehaviour" : "works",
      detail: bGotIt
        ? "second client acquired the same xact lock while the first transaction was open — unexpected"
        : "mutual exclusion holds inside a single transaction (this is the primitive that survives transaction pooling)",
    };
  } catch (err) {
    return { probe: "transaction-scoped advisory lock (pg_advisory_xact_lock)", outcome: "errors", detail: errMsg(err) };
  } finally {
    await a.end().catch(() => {});
    await b.end().catch(() => {});
  }
}

async function probeNamedPreparedStatement(url: string): Promise<ProbeResult> {
  const c = newClient(url);
  try {
    await c.connect();
    await c.query("DEALLOCATE ALL").catch(() => {});
    await c.query("PREPARE rm3_stmt AS SELECT $1::int + 1");
    // Force the pooler to hand the connection back between statements by ending the implicit txn.
    await c.query("BEGIN");
    await c.query("COMMIT");
    const { rows } = await c.query<{ "?column?": number }>("EXECUTE rm3_stmt(41)");
    return {
      probe: "named prepared statement across transactions (PREPARE / EXECUTE)",
      outcome: "works",
      detail: `EXECUTE returned ${JSON.stringify(rows[0])}`,
    };
  } catch (err) {
    return {
      probe: "named prepared statement across transactions (PREPARE / EXECUTE)",
      outcome: "errors",
      detail: errMsg(err),
    };
  } finally {
    await c.end().catch(() => {});
  }
}

async function probeTempTable(url: string): Promise<ProbeResult> {
  const c = newClient(url);
  try {
    await c.connect();
    await c.query("CREATE TEMP TABLE rm3_tmp (x int)");
    await c.query("BEGIN");
    await c.query("COMMIT");
    await c.query("INSERT INTO rm3_tmp VALUES (1)");
    const { rows } = await c.query<{ c: string }>("SELECT count(*)::text AS c FROM rm3_tmp");
    return { probe: "session temp table across transactions", outcome: "works", detail: `rows=${rows[0].c}` };
  } catch (err) {
    return { probe: "session temp table across transactions", outcome: "errors", detail: errMsg(err) };
  } finally {
    await c.end().catch(() => {});
  }
}

async function probeSessionSet(url: string): Promise<ProbeResult> {
  const c = newClient(url);
  try {
    await c.connect();
    await c.query("SET application_name = 'rm3-probe'");
    await c.query("BEGIN");
    await c.query("COMMIT");
    const { rows } = await c.query<{ application_name: string }>("SHOW application_name");
    const kept = rows[0].application_name === "rm3-probe";
    return {
      probe: "session SET survives across transactions",
      outcome: kept ? "works" : "silent-misbehaviour",
      detail: kept
        ? "application_name persisted"
        : `application_name reverted to ${JSON.stringify(rows[0].application_name)} with no error raised`,
    };
  } catch (err) {
    return { probe: "session SET survives across transactions", outcome: "errors", detail: errMsg(err) };
  } finally {
    await c.end().catch(() => {});
  }
}

async function probeSkipLocked(url: string): Promise<ProbeResult> {
  const a = newClient(url);
  const b = newClient(url);
  try {
    await a.connect();
    await b.connect();
    await a.query("DROP TABLE IF EXISTS rm3_skiplocked");
    await a.query("CREATE TABLE rm3_skiplocked (id int primary key)");
    await a.query("INSERT INTO rm3_skiplocked VALUES (1),(2)");
    await a.query("BEGIN");
    const ra = await a.query<{ id: number }>("SELECT id FROM rm3_skiplocked ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1");
    await b.query("BEGIN");
    const rb = await b.query<{ id: number }>("SELECT id FROM rm3_skiplocked ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1");
    await a.query("COMMIT");
    await b.query("COMMIT");
    const disjoint = ra.rows[0]?.id !== rb.rows[0]?.id;
    return {
      probe: "FOR UPDATE SKIP LOCKED hands two workers different rows",
      outcome: disjoint ? "works" : "silent-misbehaviour",
      detail: `worker A got id=${ra.rows[0]?.id}, worker B got id=${rb.rows[0]?.id}`,
    };
  } catch (err) {
    return { probe: "FOR UPDATE SKIP LOCKED hands two workers different rows", outcome: "errors", detail: errMsg(err) };
  } finally {
    await a.end().catch(() => {});
    await b.end().catch(() => {});
  }
}

/**
 * The decisive session-state probe. A single idle client can be handed the same physical
 * backend over and over, so "PREPARE then EXECUTE worked" proves nothing on its own.
 * This probe runs SIX concurrent clients that interleave PREPARE / SET / temp-table with
 * transaction boundaries, so the pooler is forced to shuffle backends between statements.
 */
async function probeConcurrentSessionState(url: string): Promise<ProbeResult> {
  const N = 6;
  const clients = Array.from({ length: N }, () => newClient(url));
  const failures: string[] = [];
  const wrongValues: string[] = [];
  try {
    await Promise.all(clients.map((c) => c.connect()));
    // Every client sets distinct session state, then all of them yield the backend, then
    // all of them read their state back.
    await Promise.all(
      clients.map(async (c, i) => {
        try {
          await c.query(`SET application_name = 'rm3-client-${i}'`);
          await c.query(`PREPARE rm3_p${i} AS SELECT ${i}::int`);
          await c.query(`CREATE TEMP TABLE rm3_t${i} (x int)`);
        } catch (err) {
          failures.push(`setup client ${i}: ${errMsg(err)}`);
        }
      }),
    );
    // Force transaction boundaries on every client so the pooler reassigns backends.
    for (let round = 0; round < 3; round++) {
      await Promise.all(
        clients.map(async (c) => {
          await c.query("BEGIN").catch(() => {});
          await c.query("SELECT 1").catch(() => {});
          await c.query("COMMIT").catch(() => {});
        }),
      );
    }
    await Promise.all(
      clients.map(async (c, i) => {
        try {
          const { rows } = await c.query<{ application_name: string }>("SHOW application_name");
          if (rows[0].application_name !== `rm3-client-${i}`) {
            wrongValues.push(`client ${i} SHOW application_name = ${JSON.stringify(rows[0].application_name)}`);
          }
        } catch (err) {
          failures.push(`SHOW client ${i}: ${errMsg(err)}`);
        }
        try {
          await c.query(`EXECUTE rm3_p${i}`);
        } catch (err) {
          failures.push(`EXECUTE client ${i}: ${errMsg(err)}`);
        }
        try {
          await c.query(`INSERT INTO rm3_t${i} VALUES (1)`);
        } catch (err) {
          failures.push(`temp table client ${i}: ${errMsg(err)}`);
        }
      }),
    );
    if (failures.length === 0 && wrongValues.length === 0) {
      return {
        probe: `session state under ${N} CONCURRENT clients (SET / PREPARE / TEMP TABLE)`,
        outcome: "works",
        detail: "all 6 clients kept their own application_name, prepared statement and temp table",
      };
    }
    return {
      probe: `session state under ${N} CONCURRENT clients (SET / PREPARE / TEMP TABLE)`,
      outcome: failures.length > 0 ? "errors" : "silent-misbehaviour",
      detail: [
        wrongValues.length ? `WRONG SESSION STATE READ BACK (no error raised): ${wrongValues.join(" | ")}` : "",
        failures.length ? `ERRORS: ${failures.slice(0, 6).join(" | ")}` : "",
      ]
        .filter(Boolean)
        .join(" || "),
    };
  } catch (err) {
    return {
      probe: `session state under ${N} CONCURRENT clients (SET / PREPARE / TEMP TABLE)`,
      outcome: "inconclusive",
      detail: errMsg(err),
    };
  } finally {
    await Promise.all(clients.map((c) => c.end().catch(() => {})));
  }
}

// ---------------------------------------------------------------------------
// LAYER 2 — library probes
// ---------------------------------------------------------------------------

interface LibResult {
  library: string;
  version: string;
  phaseReached: string;
  consumed: boolean;
  error: string | null;
  detail: string;
}

async function resetSchema(schema: string) {
  const c = newClient(ENDPOINTS.direct);
  await c.connect();
  await c.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await c.end();
}

async function testPgBoss(endpoint: EndpointName): Promise<LibResult> {
  const { default: PgBoss } = await import("pg-boss");
  const version = (await import("pg-boss/package.json", { with: { type: "json" } })).default.version as string;
  const schema = "pgboss_rm3";
  await resetSchema(schema);
  let phase = "construct";
  let boss: InstanceType<typeof PgBoss> | null = null;
  try {
    return await withTimeout(`pg-boss@${endpoint}`, 40_000, async () => {
      boss = new PgBoss({ connectionString: ENDPOINTS[endpoint], schema, max: 4 });
      boss.on("error", () => {
        /* recorded via phase/consumed, not thrown */
      });
      phase = "start (migrations + maintenance)";
      await boss!.start();
      phase = "createQueue";
      await boss!.createQueue("rm3q");
      phase = "work (register handler)";
      let consumedId: string | null = null;
      await boss!.work("rm3q", { pollingIntervalSeconds: 1 }, async (jobs: { id: string }[]) => {
        consumedId = jobs[0]?.id ?? null;
      });
      phase = "send";
      const id = await boss!.send("rm3q", { probe: "rm3" });
      phase = "consume";
      for (let i = 0; i < 25 && !consumedId; i++) await sleep(600);
      return {
        library: "pg-boss",
        version,
        phaseReached: consumedId ? "consume" : phase,
        consumed: Boolean(consumedId),
        error: consumedId ? null : "job was enqueued but never delivered to the worker within 15s",
        detail: `sent id=${id}; consumed id=${consumedId ?? "(none)"}`,
      };
    });
  } catch (err) {
    return {
      library: "pg-boss",
      version,
      phaseReached: phase,
      consumed: false,
      error: errMsg(err),
      detail: `failed during phase: ${phase}`,
    };
  } finally {
    try {
      await withTimeout("pg-boss stop", 8000, async () => {
        if (boss) await (boss as InstanceType<typeof PgBoss>).stop({ graceful: false });
      });
    } catch {
      /* shutdown noise is not part of the verdict */
    }
  }
}

async function testGraphileWorker(endpoint: EndpointName): Promise<LibResult> {
  const gw = await import("graphile-worker");
  const version = (await import("graphile-worker/package.json", { with: { type: "json" } })).default.version as string;
  const schema = "graphile_worker_rm3";
  await resetSchema(schema);
  let phase = "construct";
  let runner: Awaited<ReturnType<typeof gw.run>> | null = null;
  let utils: Awaited<ReturnType<typeof gw.makeWorkerUtils>> | null = null;
  try {
    return await withTimeout(`graphile-worker@${endpoint}`, 40_000, async () => {
      let consumed = false;
      phase = "run (migrations + worker start)";
      runner = await gw.run({
        connectionString: ENDPOINTS[endpoint],
        schema,
        concurrency: 1,
        pollInterval: 1000,
        noHandleSignals: true,
        taskList: {
          rm3task: async () => {
            consumed = true;
          },
        },
      });
      phase = "makeWorkerUtils";
      utils = await gw.makeWorkerUtils({ connectionString: ENDPOINTS[endpoint], schema });
      phase = "addJob";
      await utils.addJob("rm3task", { probe: "rm3" });
      phase = "consume";
      for (let i = 0; i < 25 && !consumed; i++) await sleep(600);
      return {
        library: "graphile-worker",
        version,
        phaseReached: consumed ? "consume" : phase,
        consumed,
        error: consumed ? null : "job was enqueued but never executed within 15s",
        detail: consumed ? "task executed" : "task never executed",
      };
    });
  } catch (err) {
    return {
      library: "graphile-worker",
      version,
      phaseReached: phase,
      consumed: false,
      error: errMsg(err),
      detail: `failed during phase: ${phase}`,
    };
  } finally {
    try {
      await withTimeout("graphile-worker stop", 8000, async () => {
        if (utils) await utils.release();
        if (runner) await runner.stop();
      });
    } catch {
      /* shutdown noise is not part of the verdict */
    }
  }
}

/**
 * Hand-rolled FOR UPDATE SKIP LOCKED queue with lease + heartbeat + bounded retry.
 * This is the baseline that SHOULD survive transaction pooling: it uses nothing but
 * ordinary transactions. Three concurrent workers drain 24 jobs; the test asserts
 * every job was processed exactly once.
 */
async function testHandRolled(endpoint: EndpointName): Promise<LibResult> {
  const url = ENDPOINTS[endpoint];
  const setup = newClient(ENDPOINTS.direct);
  let phase = "setup";
  try {
    await setup.connect();
    await setup.query("DROP TABLE IF EXISTS rm3_jobs");
    await setup.query(`CREATE TABLE rm3_jobs (
        id bigserial PRIMARY KEY,
        state text NOT NULL DEFAULT 'queued',
        attempts int NOT NULL DEFAULT 0,
        lease_until timestamptz,
        processed_by text
    )`);
    await setup.query("INSERT INTO rm3_jobs (state) SELECT 'queued' FROM generate_series(1,24)");
    await setup.end();

    phase = "concurrent drain";
    return await withTimeout(`hand-rolled@${endpoint}`, 40_000, async () => {
      const pool = new pg.Pool({ connectionString: url, max: 6 });
      const processed: { id: number; worker: string }[] = [];
      const worker = async (name: string) => {
        for (;;) {
          const c = await pool.connect();
          try {
            await c.query("BEGIN");
            const { rows } = await c.query<{ id: number }>(
              `UPDATE rm3_jobs SET state='running', attempts=attempts+1,
                      lease_until=now() + interval '30 seconds', processed_by=$1
                 WHERE id = (SELECT id FROM rm3_jobs
                              WHERE state='queued' OR (state='running' AND lease_until < now())
                              ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
               RETURNING id`,
              [name],
            );
            if (rows.length === 0) {
              await c.query("COMMIT");
              return;
            }
            const id = rows[0].id;
            await c.query("COMMIT");
            // "work"
            await sleep(5);
            await c.query("UPDATE rm3_jobs SET state='done', lease_until=NULL WHERE id=$1", [id]);
            processed.push({ id, worker: name });
          } finally {
            c.release();
          }
        }
      };
      await Promise.all([worker("w1"), worker("w2"), worker("w3")]);
      const check = await pool.query<{ done: string; distinct: string }>(
        "SELECT count(*) FILTER (WHERE state='done')::text AS done, count(DISTINCT id)::text AS distinct FROM rm3_jobs",
      );
      await pool.end();
      const ids = processed.map((p) => p.id);
      const unique = new Set(ids);
      const exactlyOnce = ids.length === 24 && unique.size === 24 && check.rows[0].done === "24";
      return {
        library: "hand-rolled FOR UPDATE SKIP LOCKED",
        version: `pg@${(await import("pg/package.json", { with: { type: "json" } })).default.version}`,
        phaseReached: "consume",
        consumed: exactlyOnce,
        error: exactlyOnce ? null : `expected 24 jobs processed exactly once, got claims=${ids.length} unique=${unique.size} done=${check.rows[0].done}`,
        detail: `24 jobs, 3 concurrent workers, pool max=6; claims=${ids.length} unique=${unique.size} done=${check.rows[0].done}`,
      };
    });
  } catch (err) {
    return {
      library: "hand-rolled FOR UPDATE SKIP LOCKED",
      version: "n/a",
      phaseReached: phase,
      consumed: false,
      error: errMsg(err),
      detail: `failed during phase: ${phase}`,
    };
  }
}

/** graphile-worker with polling effectively disabled: only the LISTEN/NOTIFY path can deliver. */
async function testGraphileWorkerNotifyOnly(endpoint: EndpointName): Promise<LibResult> {
  const gw = await import("graphile-worker");
  const version = (await import("graphile-worker/package.json", { with: { type: "json" } })).default.version as string;
  const schema = "graphile_worker_rm3_notify";
  await resetSchema(schema);
  let runner: Awaited<ReturnType<typeof gw.run>> | null = null;
  let utils: Awaited<ReturnType<typeof gw.makeWorkerUtils>> | null = null;
  try {
    return await withTimeout(`graphile-worker-notify@${endpoint}`, 60_000, async () => {
      let consumed = false;
      runner = await gw.run({
        connectionString: ENDPOINTS[endpoint],
        schema,
        concurrency: 1,
        pollInterval: 60_000,
        noHandleSignals: true,
        taskList: { rm3notify: async () => { consumed = true; } },
      });
      // Let the LISTEN settle before enqueuing, so a delivered job is attributable to NOTIFY.
      await sleep(3000);
      utils = await gw.makeWorkerUtils({ connectionString: ENDPOINTS[endpoint], schema });
      await utils.addJob("rm3notify", { probe: "rm3" });
      for (let i = 0; i < 34 && !consumed; i++) await sleep(600);
      return {
        library: "graphile-worker (NOTIFY fast-path only)",
        version,
        phaseReached: consumed ? "consume" : "waiting for notification",
        consumed,
        error: consumed ? null : "job never ran within 20s while polling was set to 60s — the LISTEN/NOTIFY wake-up did not arrive",
        detail: consumed
          ? "job ran well inside the 20s window, so the LISTEN \"jobs:insert\" notification was delivered"
          : "job did not run inside the 20s window; the worker would only pick it up on the next 60s poll",
      };
    });
  } catch (err) {
    return {
      library: "graphile-worker (NOTIFY fast-path only)",
      version,
      phaseReached: "error",
      consumed: false,
      error: errMsg(err),
      detail: "harness error",
    };
  } finally {
    try {
      await withTimeout("gw-notify stop", 8000, async () => {
        if (utils) await utils.release();
        if (runner) await runner.stop();
      });
    } catch { /* shutdown noise is not part of the verdict */ }
  }
}

// ---------------------------------------------------------------------------

async function main() {
  const report: Record<string, unknown> = {
    generatedAtUtc: new Date().toISOString(),
    purpose:
      "ADR-RM-006 Deliverable 3 — replaces ADR-RM-005's documentation-derived claim that transaction " +
      "pooling breaks pg-boss and Graphile Worker with measurement against local pinned containers.",
    honestyNote:
      "PgBouncer transaction mode is the reference implementation of transaction pooling and is what " +
      "Supabase's Dedicated Pooler runs, but it is NOT Supavisor (a separate Elixir implementation, " +
      "and the only pooler available on Supabase Free/Nano). Results below are evidence about " +
      "transaction-pooling SEMANTICS. They were NOT measured against Supavisor itself, and they were " +
      "NOT measured against TencentDB. Treat the Supavisor extrapolation as an inference, clearly labelled.",
    images: {
      postgres: "postgres:16.10-bookworm @ sha256:38471f330eb885e04de130b768d6db4e10469e2311879c7e5c699f6d2d8a1c74",
      pgbouncer: "edoburu/pgbouncer:v1.24.1-p1 @ sha256:3db3d7223e93af52b4116f642951a1a5fa44702a88c2a59cf7562cac19320c9e",
    },
    pgbouncerConfig: {
      max_client_conn: 100,
      default_pool_size: 20,
      auth_type: "scram-sha-256",
      max_prepared_statements: "0 (PgBouncer default — named prepared statements NOT tracked by the pooler)",
    },
    endpoints: {
      direct: "PostgreSQL 16.10, no pooler, port 55432",
      session: "PgBouncer 1.24.1 pool_mode=session, port 56433",
      txn: "PgBouncer 1.24.1 pool_mode=transaction, default_pool_size=20, port 56432",
      txn_pool2: "PgBouncer 1.24.1 pool_mode=transaction, default_pool_size=2, port 56434 — FORCED MULTIPLEXING. This is the honest worst case: with a larger pool and a single idle client, PgBouncer happens to hand the same backend back every time, which masks session-state loss. default_pool_size=2 with 6 concurrent logical clients guarantees backends are shared and reshuffled. (default_pool_size=1 was tried first and deadlocked every probe that legitimately needs two concurrent open transactions, which is pool exhaustion rather than a session-semantics result, so it was replaced by 2.)",
    },
    libraryPrimitiveAudit: {
      "pg-boss@10.3.2":
        "Source audit of node_modules/pg-boss/src: the ONLY lock primitive is pg_advisory_xact_lock " +
        "(plans.js advisoryLock(), wrapped in BEGIN; SET LOCAL lock_timeout; …; COMMIT) — a TRANSACTION-scoped " +
        "lock, not a session-scoped one. No SQL LISTEN/NOTIFY is used for job delivery (manager.js notify() is an " +
        "in-process EventEmitter call, not pg_notify). No named PREPARE. Job fetching is polling-based.",
      "graphile-worker@0.16.6":
        "Source audit of node_modules/graphile-worker: job fetching uses FOR UPDATE SKIP LOCKED (sql/0000*.sql). " +
        "No advisory locks anywhere. Low-latency wake-up uses SQL LISTEN: main.js issues " +
        "LISTEN \"jobs:insert\"; LISTEN \"worker:migrate\"; and migrate.js uses pg_notify. " +
        "pollInterval is the fallback when the notification never arrives.",
    },
    primitives: {} as Record<string, ProbeResult[]>,
    libraries: {} as Record<string, LibResult[]>,
  };

  const names: EndpointName[] = ["direct", "session", "txn", "txn_pool2"];

  for (const name of names) {
    const url = ENDPOINTS[name];
    console.log(`\n===== PRIMITIVES @ ${name} =====`);
    const probes: ProbeResult[] = [];
    for (const fn of [
      probeListenNotify,
      probeSessionAdvisoryLock,
      probeXactAdvisoryLock,
      probeNamedPreparedStatement,
      probeTempTable,
      probeSessionSet,
      probeSkipLocked,
      probeConcurrentSessionState,
    ]) {
      const r = await withTimeout(`${fn.name}@${name}`, 30_000, () => fn(url)).catch((err) => ({
        probe: fn.name,
        outcome: "inconclusive" as const,
        detail: errMsg(err),
      }));
      probes.push(r);
      console.log(`  ${r.outcome.padEnd(20)} ${r.probe} :: ${r.detail}`);
    }
    (report.primitives as Record<string, ProbeResult[]>)[name] = probes;
  }

  console.log("\n===== GRAPHILE WORKER NOTIFY FAST-PATH (pollInterval 60s: only LISTEN/NOTIFY can deliver) =====");
  const notifyPath: Record<string, LibResult> = {};
  for (const name of names) {
    const r = await testGraphileWorkerNotifyOnly(name);
    notifyPath[name] = r;
    console.log(`  ${r.consumed ? "DELIVERED VIA NOTIFY" : "NOT DELIVERED (notify path dead)"} @${name} :: ${r.detail}`);
  }
  report.graphileWorkerNotifyFastPath = {
    method:
      "graphile-worker run() with pollInterval=60000ms and a 20s observation window. Polling cannot fire " +
      "inside the window, so a job that runs proves the LISTEN \"jobs:insert\" notification was delivered; " +
      "a job that does not run proves the notify fast-path is dead and the worker is polling-only.",
    results: notifyPath,
  };

  for (const name of names) {
    console.log(`\n===== LIBRARIES @ ${name} =====`);
    const results: LibResult[] = [];
    for (const fn of [testPgBoss, testGraphileWorker, testHandRolled]) {
      const r = await fn(name);
      results.push(r);
      console.log(
        `  ${r.consumed ? "CONSUMED " : "FAILED   "} ${r.library}@${r.version} phase=${r.phaseReached} err=${r.error ?? "-"}`,
      );
    }
    (report.libraries as Record<string, LibResult[]>)[name] = results;
  }

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nwrote ${OUT}`);
}

process.on("unhandledRejection", (reason) => {
  console.error("[harness] unhandledRejection (recorded, not fatal):", errMsg(reason));
});

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
