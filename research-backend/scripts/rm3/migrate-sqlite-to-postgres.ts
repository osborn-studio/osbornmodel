#!/usr/bin/env tsx
/**
 * RM-3B one-shot migration from a verified SQLite online backup to PostgreSQL.
 * The target must be empty. All six tables move in one transaction and are
 * verified by row counts plus content digests before commit.
 */
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import pg, { type PoolClient } from "pg";
import { canonicalJson, sha256Hex } from "../rm2/inventory";

const TABLES = ["jobs", "sections", "reports", "fresh_data_runs", "corpus_docs", "job_queue"] as const;
export type TableName = (typeof TABLES)[number];
type Row = Record<string, unknown>;
type Dataset = Record<TableName, Row[]>;

interface TextTransformReport {
  strategy: "NUL_TO_SYMBOL_FOR_NULL_U+2400";
  affectedCells: number;
  nulCharacters: number;
  columns: Record<string, number>;
  sentinelCollisionCheck: "PASS";
  reversible: true;
}

const EXPECTED_HOST = "aws-0-ap-southeast-1.pooler.supabase.com";
const EXPECTED_USER = "osbornmodel_migrator.xwawomhbenqjexuqiniv";
const EVIDENCE_PATH = resolve("../docs/evidence/rm3/2026-08-03-sqlite-postgres-migration.json");
const NUL_SENTINEL = "\u2400";

const ORDER_BY: Record<TableName, string> = {
  jobs: "id",
  sections: "job_id, idx",
  reports: "job_id",
  fresh_data_runs: "id",
  corpus_docs: "id",
  job_queue: "job_id",
};

const EXPECTED_COLUMNS: Record<TableName, readonly string[]> = {
  jobs: ["id", "owner_id", "company", "notes", "task_type", "input_json", "status", "stage", "progress", "error", "created_at", "updated_at"],
  sections: ["job_id", "idx", "title", "draft_md", "verify_status", "verify_notes", "citations_json"],
  reports: ["job_id", "html", "created_at"],
  fresh_data_runs: ["id", "owner_id", "entity", "query", "fields_json", "provider", "status", "degradation_reason", "facts_json", "attempted_at", "completed_at"],
  corpus_docs: ["id", "url", "title", "snippet", "topic", "provider", "source_type", "date", "created_at"],
  job_queue: ["job_id", "payload", "idempotency_key", "state", "attempts", "max_attempts", "next_run_at", "lease_id", "owner", "leased_until", "last_error", "created_at", "updated_at"],
};

function safeError(error: unknown): string {
  const candidate = error as { code?: string; message?: string };
  return `${candidate.code ? `[${candidate.code}] ` : ""}${candidate.message ?? String(error)}`
    .split("\n")[0]
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[database-url-redacted]");
}

function normalTime(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const raw = String(value);
  const explicit = /(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(raw) ? raw : `${raw.replace(" ", "T")}Z`;
  const parsed = new Date(explicit);
  if (Number.isNaN(parsed.valueOf())) throw new Error("invalid timestamp encountered during migration");
  return parsed.toISOString();
}

function normalIntegerText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function transformSourceRow(table: TableName, raw: Row, report: TextTransformReport): Row {
  return Object.fromEntries(
    Object.entries(raw).map(([column, value]) => {
      if (typeof value !== "string") return [column, value];
      if (value.includes(NUL_SENTINEL)) {
        throw new Error(`source contains reserved U+2400 sentinel in ${table}.${column}; reversible NUL mapping refused`);
      }
      const nulCharacters = [...value].filter((character) => character === "\u0000").length;
      if (nulCharacters === 0) return [column, value];
      report.affectedCells += 1;
      report.nulCharacters += nulCharacters;
      report.columns[`${table}.${column}`] = (report.columns[`${table}.${column}`] ?? 0) + 1;
      return [column, value.replaceAll("\u0000", NUL_SENTINEL)];
    }),
  );
}

function normalise(table: TableName, input: Row, textTransform?: TextTransformReport): Row {
  const raw = textTransform ? transformSourceRow(table, input, textTransform) : input;
  switch (table) {
    case "jobs":
      return {
        id: String(raw.id), owner_id: raw.owner_id ?? null, company: String(raw.company), notes: raw.notes ?? null,
        task_type: String(raw.task_type), input_json: raw.input_json ?? null, status: String(raw.status),
        stage: raw.stage ?? null, progress: Number(raw.progress), error: raw.error ?? null,
        created_at: normalTime(raw.created_at), updated_at: normalTime(raw.updated_at),
      };
    case "sections":
      return {
        job_id: String(raw.job_id), idx: Number(raw.idx), title: String(raw.title), draft_md: raw.draft_md ?? null,
        verify_status: raw.verify_status ?? null, verify_notes: raw.verify_notes ?? null,
        citations_json: String(raw.citations_json),
      };
    case "reports":
      return { job_id: String(raw.job_id), html: String(raw.html), created_at: normalTime(raw.created_at) };
    case "fresh_data_runs":
      return {
        id: String(raw.id), owner_id: raw.owner_id ?? null, entity: String(raw.entity), query: String(raw.query),
        fields_json: String(raw.fields_json), provider: String(raw.provider), status: String(raw.status),
        degradation_reason: raw.degradation_reason ?? null, facts_json: String(raw.facts_json),
        attempted_at: normalTime(raw.attempted_at), completed_at: normalTime(raw.completed_at),
      };
    case "corpus_docs":
      return {
        id: normalIntegerText(raw.id), url: String(raw.url), title: String(raw.title), snippet: String(raw.snippet),
        topic: String(raw.topic), provider: raw.provider ?? null, source_type: raw.source_type ?? null,
        date: raw.date ?? null, created_at: normalTime(raw.created_at),
      };
    case "job_queue":
      return {
        job_id: String(raw.job_id), payload: String(raw.payload), idempotency_key: raw.idempotency_key ?? null,
        state: String(raw.state), attempts: Number(raw.attempts), max_attempts: Number(raw.max_attempts),
        next_run_at: normalIntegerText(raw.next_run_at), lease_id: raw.lease_id ?? null, owner: raw.owner ?? null,
        leased_until: normalIntegerText(raw.leased_until), last_error: raw.last_error ?? null,
        created_at: normalIntegerText(raw.created_at), updated_at: normalIntegerText(raw.updated_at),
      };
  }
}

function digest(rows: Row[]): string {
  const hash = createHash("sha256");
  for (const row of rows) {
    hash.update(JSON.stringify(row));
    hash.update("\n");
  }
  return hash.digest("hex");
}

function summaries(dataset: Dataset): { counts: Record<TableName, number>; digests: Record<TableName, string> } {
  return {
    counts: Object.fromEntries(TABLES.map((table) => [table, dataset[table].length])) as Record<TableName, number>,
    digests: Object.fromEntries(TABLES.map((table) => [table, digest(dataset[table])])) as Record<TableName, string>,
  };
}

export async function summarizePostgres(pool: pg.Pool): Promise<{
  counts: Record<TableName, number>;
  digests: Record<TableName, string>;
}> {
  const client = await pool.connect();
  try {
    return summaries(await readTarget(client));
  } finally {
    client.release();
  }
}

function readSource(sourcePath: string): {
  data: Dataset;
  integrity: string;
  absentTables: TableName[];
  absentColumns: Record<string, string[]>;
  textTransform: TextTransformReport;
} {
  if (!existsSync(sourcePath)) throw new Error(`source backup not found: ${basename(sourcePath)}`);
  const db = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    const integrity = String(db.pragma("integrity_check", { simple: true }));
    if (integrity !== "ok") throw new Error("source SQLite integrity_check failed");
    const known = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((row) => row.name),
    );
    const absentTables = TABLES.filter((table) => !known.has(table));
    const allowedAbsent = new Set<TableName>(["fresh_data_runs"]);
    const unexpectedAbsent = absentTables.filter((table) => !allowedAbsent.has(table));
    if (unexpectedAbsent.length > 0) throw new Error(`required source table missing: ${unexpectedAbsent.join(",")}`);
    const absentColumns: Record<string, string[]> = {};
    for (const table of TABLES.filter((candidate) => known.has(candidate))) {
      const present = new Set(
        (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name),
      );
      const missing = EXPECTED_COLUMNS[table].filter((column) => !present.has(column));
      if (missing.length > 0) absentColumns[table] = [...missing];
    }
    const unexpectedColumns = Object.entries(absentColumns).filter(
      ([table, columns]) => !(table === "jobs" && columns.length === 1 && columns[0] === "owner_id"),
    );
    if (unexpectedColumns.length > 0) throw new Error("source schema is missing unexpected columns");
    const textTransform: TextTransformReport = {
      strategy: "NUL_TO_SYMBOL_FOR_NULL_U+2400",
      affectedCells: 0,
      nulCharacters: 0,
      columns: {},
      sentinelCollisionCheck: "PASS",
      reversible: true,
    };
    const data = {} as Dataset;
    for (const table of TABLES) {
      const rows = known.has(table)
        ? db.prepare(`SELECT * FROM ${table} ORDER BY ${ORDER_BY[table]}`).all() as Row[]
        : [];
      data[table] = rows.map((row) => normalise(table, row, textTransform));
    }
    return { data, integrity, absentTables, absentColumns, textTransform };
  } finally {
    db.close();
  }
}

async function readTarget(client: PoolClient): Promise<Dataset> {
  const data = {} as Dataset;
  for (const table of TABLES) {
    const result = await client.query<Row>(`SELECT * FROM research.${table} ORDER BY ${ORDER_BY[table]}`);
    data[table] = result.rows.map((row) => normalise(table, row));
  }
  return data;
}

async function assertTargetEmpty(client: PoolClient): Promise<void> {
  for (const table of TABLES) {
    const result = await client.query<{ count: string }>(`SELECT count(*)::text AS count FROM research.${table}`);
    if (result.rows[0]?.count !== "0") throw new Error(`target is not empty: research.${table}`);
  }
}

async function insertDataset(client: PoolClient, data: Dataset): Promise<void> {
  await client.query(
    `INSERT INTO research.jobs
     SELECT id::uuid, owner_id, company, notes, task_type, input_json, status, stage, progress, error,
            created_at::timestamptz, updated_at::timestamptz
       FROM jsonb_to_recordset($1::jsonb) AS x(
         id text, owner_id text, company text, notes text, task_type text, input_json text, status text,
         stage text, progress integer, error text, created_at text, updated_at text)`,
    [JSON.stringify(data.jobs)],
  );
  await client.query(
    `INSERT INTO research.sections
     SELECT job_id::uuid, idx, title, draft_md, verify_status, verify_notes, citations_json
       FROM jsonb_to_recordset($1::jsonb) AS x(
         job_id text, idx integer, title text, draft_md text, verify_status text, verify_notes text, citations_json text)`,
    [JSON.stringify(data.sections)],
  );
  await client.query(
    `INSERT INTO research.reports
     SELECT job_id::uuid, html, created_at::timestamptz
       FROM jsonb_to_recordset($1::jsonb) AS x(job_id text, html text, created_at text)`,
    [JSON.stringify(data.reports)],
  );
  await client.query(
    `INSERT INTO research.fresh_data_runs
     SELECT id::uuid, owner_id, entity, query, fields_json, provider, status, degradation_reason, facts_json,
            attempted_at::timestamptz, completed_at::timestamptz
       FROM jsonb_to_recordset($1::jsonb) AS x(
         id text, owner_id text, entity text, query text, fields_json text, provider text, status text,
         degradation_reason text, facts_json text, attempted_at text, completed_at text)`,
    [JSON.stringify(data.fresh_data_runs)],
  );
  await client.query(
    `INSERT INTO research.corpus_docs (id,url,title,snippet,topic,provider,source_type,date,created_at)
     SELECT id::bigint, url, title, snippet, topic, provider, source_type, date, created_at::timestamptz
       FROM jsonb_to_recordset($1::jsonb) AS x(
         id text, url text, title text, snippet text, topic text, provider text, source_type text, date text, created_at text)`,
    [JSON.stringify(data.corpus_docs)],
  );
  await client.query(
    `INSERT INTO research.job_queue
     SELECT job_id::uuid, payload, idempotency_key, state, attempts, max_attempts, next_run_at::bigint,
            lease_id::uuid, owner, leased_until::bigint, last_error, created_at::bigint, updated_at::bigint
       FROM jsonb_to_recordset($1::jsonb) AS x(
         job_id text, payload text, idempotency_key text, state text, attempts integer, max_attempts integer,
         next_run_at text, lease_id text, owner text, leased_until text, last_error text, created_at text, updated_at text)`,
    [JSON.stringify(data.job_queue)],
  );
  await client.query(
    `SELECT setval(pg_get_serial_sequence('research.corpus_docs','id'),
                   greatest(coalesce((SELECT max(id) FROM research.corpus_docs), 1), 1),
                   EXISTS (SELECT 1 FROM research.corpus_docs))`,
  );
}

export interface MigrationReport {
  verdict: "PASS";
  generatedAtUtc: string;
  source: {
    name: string;
    pathDigest: string;
    fileSha256: string;
    integrityCheck: string;
    absentTables: TableName[];
    absentColumns: Record<string, string[]>;
    textTransform: TextTransformReport;
  };
  target: { projectRef: string; pooler: string; tls: string; transaction: string };
  counts: Record<TableName, number>;
  digests: Record<TableName, string>;
  countsMatch: true;
  digestsMatch: true;
}

export async function migrateSqliteToPostgres(sourcePath: string, pool: pg.Pool): Promise<MigrationReport> {
  const absoluteSource = resolve(sourcePath);
  const source = readSource(absoluteSource);
  const expected = summaries(source.data);
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
    await assertTargetEmpty(client);
    await insertDataset(client, source.data);
    const target = summaries(await readTarget(client));
    if (canonicalJson(target.counts) !== canonicalJson(expected.counts)) throw new Error("row-count verification failed");
    if (canonicalJson(target.digests) !== canonicalJson(expected.digests)) throw new Error("logical-digest verification failed");
    await client.query("COMMIT");
    return {
      verdict: "PASS",
      generatedAtUtc: new Date().toISOString(),
      source: {
        name: basename(absoluteSource), pathDigest: sha256Hex(absoluteSource).slice(0, 16),
        fileSha256: sha256Hex(readFileSync(absoluteSource)), integrityCheck: source.integrity,
        absentTables: source.absentTables,
        absentColumns: source.absentColumns,
        textTransform: source.textTransform,
      },
      target: {
        projectRef: "xwawomhbenqjexuqiniv", pooler: "Supavisor session mode (5432)",
        tls: "CA verified; rejectUnauthorized=true", transaction: "single SERIALIZABLE transaction",
      },
      counts: target.counts,
      digests: target.digests,
      countsMatch: true,
      digestsMatch: true,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function validateProductionTarget(connectionString: string): void {
  const target = new URL(connectionString);
  if (
    target.protocol !== "postgresql:" || target.hostname !== EXPECTED_HOST || target.port !== "5432" ||
    decodeURIComponent(target.username) !== EXPECTED_USER || target.pathname !== "/postgres" ||
    [...target.searchParams].length !== 0
  ) throw new Error("refusing target: expected the approved RM-3B migrator session-pooler endpoint");
}

function connectionStringFromPasswordFile(path: string): string {
  const password = readFileSync(path, "utf8").trim();
  if (!password) throw new Error("migrator password file is empty");
  return `postgresql://${encodeURIComponent(EXPECTED_USER)}:${encodeURIComponent(password)}@${EXPECTED_HOST}:5432/postgres`;
}

const isCli = process.argv[1]?.endsWith("migrate-sqlite-to-postgres.ts");
if (isCli) {
  void (async () => {
    const sourcePath = process.argv[2];
    const passwordPath = process.env.RM3_MIGRATION_DATABASE_PASSWORD_PATH;
    const connectionString = process.env.RM3_MIGRATION_DATABASE_URL ??
      (passwordPath ? connectionStringFromPasswordFile(passwordPath) : undefined);
    const caPath = process.env.RM3_MIGRATION_CA_PATH;
    if (!sourcePath || !connectionString || !caPath) {
      console.error("usage: rm3:migrate -- <verified-sqlite-backup>; migrator URL or password-file path plus RM3_MIGRATION_CA_PATH are required");
      process.exit(2);
    }
    try {
      validateProductionTarget(connectionString);
      const pool = new pg.Pool({
        connectionString, max: 1, application_name: "osbornmodel-rm3b-migrator",
        ssl: { ca: readFileSync(caPath, "utf8"), rejectUnauthorized: true },
      });
      pool.on("error", () => undefined);
      try {
        const report = await migrateSqliteToPostgres(sourcePath, pool);
        writeFileSync(EVIDENCE_PATH, `${canonicalJson(report)}\n`, { mode: 0o644 });
        process.stdout.write(`${canonicalJson({ verdict: report.verdict, counts: report.counts, countsMatch: report.countsMatch, digestsMatch: report.digestsMatch, evidence: EVIDENCE_PATH })}\n`);
      } finally {
        await pool.end();
      }
    } catch (error) {
      console.error(safeError(error));
      process.exit(1);
    }
  })();
}
