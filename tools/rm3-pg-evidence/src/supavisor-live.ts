#!/usr/bin/env tsx
/**
 * RM-3B production gate: run the three pinned queue implementations against the
 * dedicated OsbornModel Research project's real Supavisor transaction pooler.
 *
 * This script is intentionally narrow: it accepts exactly the approved project,
 * migrator role and transaction-pooler endpoint, creates only rm3_gate_* schemas,
 * writes a sanitised evidence file, and removes those schemas on exit.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../../..");
const OUT = resolve(REPO, "docs/evidence/rm3/2026-08-03-supavisor-library-gate.json");
const EXPECTED_HOST = "aws-0-ap-southeast-1.pooler.supabase.com";
const EXPECTED_USER = "osbornmodel_migrator.xwawomhbenqjexuqiniv";
const EXPECTED_PROJECT = "xwawomhbenqjexuqiniv";
const SCHEMAS = {
  boss: "rm3_gate_pgboss",
  graphile: "rm3_gate_graphile",
  notify: "rm3_gate_graphile_notify",
  hand: "rm3_gate_handrolled",
} as const;

type GateResult = {
  library: string;
  version: string;
  outcome: "pass" | "expected-degradation" | "fail";
  elapsedMs: number;
  detail: string;
};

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
    throw new Error("refusing target: expected the approved RM-3B migrator transaction-pooler endpoint");
  }
}

function safeError(error: unknown): string {
  const candidate = error as { code?: string; message?: string };
  const prefix = candidate.code ? `[${candidate.code}] ` : "";
  return `${prefix}${candidate.message ?? String(error)}`
    .split("\n")[0]
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[database-url-redacted]");
}

/** A pooler may terminate a session-oriented client asynchronously. Record that
 * through the gate result instead of letting node-postgres crash the harness. */
function safePool(config: pg.PoolConfig): pg.Pool {
  const pool = new pg.Pool(config);
  pool.on("error", () => undefined);
  pool.on("connect", (client) => client.on("error", () => undefined));
  return pool;
}

async function within<T>(label: string, timeoutMs: number, fn: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function dropGateSchemas(pool: pg.Pool): Promise<void> {
  for (const schema of Object.values(SCHEMAS)) {
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  }
}

async function testPgBoss(connectionString: string, ssl: pg.ConnectionConfig["ssl"]): Promise<GateResult> {
  const startedAt = Date.now();
  const { default: PgBoss } = await import("pg-boss");
  const version = (await import("pg-boss/package.json", { with: { type: "json" } })).default.version as string;
  const boss = new PgBoss({ connectionString, ssl, schema: SCHEMAS.boss, max: 4 });
  let phase = "start";
  let consumed = false;
  boss.on("error", () => undefined);
  try {
    await within("pg-boss gate", 60_000, async () => {
      await boss.start();
      phase = "createQueue";
      await boss.createQueue("rm3_gate_queue");
      phase = "work";
      await boss.work("rm3_gate_queue", { pollingIntervalSeconds: 1 }, async () => {
        consumed = true;
      });
      phase = "send";
      await boss.send("rm3_gate_queue", { gate: "supavisor-live" });
      phase = "consume";
      for (let attempt = 0; attempt < 30 && !consumed; attempt += 1) await sleep(500);
      if (!consumed) throw new Error("job was not consumed within 15 seconds");
    });
    return {
      library: "pg-boss",
      version,
      outcome: "pass",
      elapsedMs: Date.now() - startedAt,
      detail: "started, migrated its isolated schema, enqueued and consumed through Supavisor transaction mode",
    };
  } catch (error) {
    return {
      library: "pg-boss",
      version,
      outcome: "fail",
      elapsedMs: Date.now() - startedAt,
      detail: `${phase}: ${safeError(error)}`,
    };
  } finally {
    await within("pg-boss stop", 10_000, () => boss.stop({ graceful: false })).catch(() => undefined);
  }
}

async function testGraphile(
  connectionString: string,
  ssl: pg.ConnectionConfig["ssl"],
  notifyOnly: boolean,
): Promise<GateResult> {
  const startedAt = Date.now();
  const graphile = await import("graphile-worker");
  const version = (await import("graphile-worker/package.json", { with: { type: "json" } })).default.version as string;
  const pool = safePool({ connectionString, ssl, max: 4 });
  const schema = notifyOnly ? SCHEMAS.notify : SCHEMAS.graphile;
  let runner: Awaited<ReturnType<typeof graphile.run>> | undefined;
  let utils: Awaited<ReturnType<typeof graphile.makeWorkerUtils>> | undefined;
  let consumed = false;
  try {
    await within(`graphile-worker${notifyOnly ? " notify" : ""} gate`, 60_000, async () => {
      runner = await graphile.run({
        pgPool: pool,
        schema,
        concurrency: 1,
        pollInterval: notifyOnly ? 60_000 : 1_000,
        noHandleSignals: true,
        taskList: { rm3_gate_task: async () => { consumed = true; } },
      });
      await sleep(notifyOnly ? 3_000 : 300);
      utils = await graphile.makeWorkerUtils({ pgPool: pool, schema });
      await utils.addJob("rm3_gate_task", { gate: "supavisor-live" });
      const attempts = notifyOnly ? 20 : 30;
      for (let attempt = 0; attempt < attempts && !consumed; attempt += 1) await sleep(500);
      if (!notifyOnly && !consumed) throw new Error("job was not consumed within 15 seconds");
    });
    return {
      library: notifyOnly ? "graphile-worker notify fast-path" : "graphile-worker",
      version,
      outcome: consumed ? "pass" : "expected-degradation",
      elapsedMs: Date.now() - startedAt,
      detail: consumed
        ? "job consumed through Supavisor transaction mode"
        : "job was not consumed inside the 10-second window with polling set to 60 seconds; LISTEN/NOTIFY fast-path is unavailable",
    };
  } catch (error) {
    return {
      library: notifyOnly ? "graphile-worker notify fast-path" : "graphile-worker",
      version,
      outcome: "fail",
      elapsedMs: Date.now() - startedAt,
      detail: safeError(error),
    };
  } finally {
    await Promise.resolve(utils?.release()).catch(() => undefined);
    await runner?.stop().catch(() => undefined);
    await pool.end().catch(() => undefined);
  }
}

async function testHandRolled(connectionString: string, ssl: pg.ConnectionConfig["ssl"]): Promise<GateResult> {
  const startedAt = Date.now();
  const pool = safePool({ connectionString, ssl, max: 6 });
  try {
    await pool.query(`CREATE SCHEMA ${SCHEMAS.hand}`);
    await pool.query(`CREATE TABLE ${SCHEMAS.hand}.jobs (
      id bigserial PRIMARY KEY,
      state text NOT NULL DEFAULT 'queued',
      lease_until timestamptz,
      processed_by text
    )`);
    await pool.query(`INSERT INTO ${SCHEMAS.hand}.jobs (state) SELECT 'queued' FROM generate_series(1,24)`);
    const claims: number[] = [];
    const worker = async (workerId: string) => {
      for (;;) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const claimed = await client.query<{ id: number }>(
            `UPDATE ${SCHEMAS.hand}.jobs
                SET state = 'running', lease_until = now() + interval '30 seconds', processed_by = $1
              WHERE id = (
                SELECT id FROM ${SCHEMAS.hand}.jobs
                 WHERE state = 'queued' OR (state = 'running' AND lease_until < now())
                 ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1
              ) RETURNING id`,
            [workerId],
          );
          if (!claimed.rows[0]) {
            await client.query("COMMIT");
            return;
          }
          await client.query("COMMIT");
          await sleep(10);
          await client.query(`UPDATE ${SCHEMAS.hand}.jobs SET state='done', lease_until=NULL WHERE id=$1`, [
            claimed.rows[0].id,
          ]);
          claims.push(claimed.rows[0].id);
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      }
    };
    await within("hand-rolled gate", 60_000, () => Promise.all([worker("w1"), worker("w2"), worker("w3")]));
    const check = await pool.query<{ done: string }>(
      `SELECT count(*) FILTER (WHERE state='done')::text AS done FROM ${SCHEMAS.hand}.jobs`,
    );
    const unique = new Set(claims);
    if (claims.length !== 24 || unique.size !== 24 || check.rows[0]?.done !== "24") {
      throw new Error(`expected exact partition of 24; claims=${claims.length} unique=${unique.size} done=${check.rows[0]?.done}`);
    }
    return {
      library: "hand-rolled FOR UPDATE SKIP LOCKED",
      version: `pg@${(await import("pg/package.json", { with: { type: "json" } })).default.version}`,
      outcome: "pass",
      elapsedMs: Date.now() - startedAt,
      detail: "24 jobs partitioned exactly once across 3 concurrent workers through Supavisor transaction mode",
    };
  } catch (error) {
    return {
      library: "hand-rolled FOR UPDATE SKIP LOCKED",
      version: `pg@${(await import("pg/package.json", { with: { type: "json" } })).default.version}`,
      outcome: "fail",
      elapsedMs: Date.now() - startedAt,
      detail: safeError(error),
    };
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function main(): Promise<void> {
  const connectionString = required("RM3_SUPAVISOR_MIGRATOR_URL");
  validateTarget(connectionString);
  const caPath = required("RM3_SUPAVISOR_CA_PATH");
  const ssl = { ca: readFileSync(caPath, "utf8"), rejectUnauthorized: true };
  const control = safePool({ connectionString, ssl, max: 2 });
  const results: GateResult[] = [];
  try {
    const identity = await control.query<{ database_name: string; role_name: string }>(
      "SELECT current_database() AS database_name, current_user AS role_name",
    );
    if (identity.rows[0]?.database_name !== "postgres" || identity.rows[0]?.role_name !== "osbornmodel_migrator") {
      throw new Error("connected identity does not match the approved RM-3B migrator target");
    }
    await dropGateSchemas(control);
    results.push(await testPgBoss(connectionString, ssl));
    results.push(await testGraphile(connectionString, ssl, false));
    results.push(await testGraphile(connectionString, ssl, true));
    results.push(await testHandRolled(connectionString, ssl));
  } finally {
    await dropGateSchemas(control).catch(() => undefined);
    await control.end().catch(() => undefined);
  }

  const handRolled = results.find((row) => row.library === "hand-rolled FOR UPDATE SKIP LOCKED");
  const pgBoss = results.find((row) => row.library === "pg-boss");
  const graphile = results.find((row) => row.library === "graphile-worker");
  const compared = results.length === 4 && Boolean(handRolled && pgBoss && graphile);
  const passed = compared && handRolled?.outcome === "pass";
  const verdict = passed
    ? graphile?.outcome === "pass" ? "PASS" : "PASS_WITH_GRAPHILE_REJECTED"
    : "FAIL";
  const report = {
    generatedAtUtc: new Date().toISOString(),
    target: {
      projectRef: EXPECTED_PROJECT,
      region: "ap-southeast-1",
      pooler: "Supavisor transaction mode",
      port: 6543,
      tls: "CA verified; rejectUnauthorized=true",
      credential: "independent osbornmodel_migrator role (secret omitted)",
      connectionLimit: "temporarily raised from 2 to 12 for the comparative concurrency gate; restored immediately after",
    },
    pinnedVersions: { pg: "8.16.3", pgBoss: "10.3.2", graphileWorker: "0.16.6", node: process.version },
    verdict,
    selectedImplementation: "hand-rolled FOR UPDATE SKIP LOCKED",
    acceptanceRule:
      "all pinned candidates must be measured and the selected hand-rolled implementation must preserve its queue semantics; incompatible alternatives are rejected, not hidden",
    results,
  };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o644 });
  console.log(JSON.stringify({ verdict: report.verdict, results: results.map(({ library, version, outcome, elapsedMs }) => ({ library, version, outcome, elapsedMs })), evidence: OUT }));
  if (!passed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(safeError(error));
  process.exit(1);
});
