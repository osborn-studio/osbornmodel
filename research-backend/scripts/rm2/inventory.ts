// RM-2 safe database inventory.
//
// Operates on a COPIED, quiesced database file. Opens strictly read-only,
// queries only SQLite metadata and aggregate counts, and emits canonical
// (deterministically ordered) JSON. It never emits row contents, credentials,
// report HTML, corpus text, or absolute paths: the database is referenced by
// basename plus a short digest of its absolute path.
//
// Exit contract (CLI): non-zero if the file is missing, unreadable, or
// `PRAGMA integrity_check` is not exactly "ok".
import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { readFileSync, statSync, existsSync } from "node:fs";
import { basename, resolve } from "node:path";

interface SqliteMasterRow {
  type: string;
  name: string;
  tbl_name: string;
  sql: string | null;
}

export interface Inventory {
  database: {
    name: string;
    /** sha256(absolute path) truncated to 16 hex chars — identifies without revealing. */
    pathDigest: string;
    sizeBytes: number;
    walSidecarBytes: number;
  };
  schema: { schemaVersion: number; userVersion: number };
  journalMode: string;
  integrityCheck: string;
  pageCount: number;
  pageSize: number;
  tables: string[];
  ftsTables: string[];
  ftsShadowTables: string[];
  indexes: string[];
  triggers: string[];
  /** trigger name -> table the trigger fires on (dependency map). */
  triggerTables: Record<string, string>;
  rowCounts: Record<string, number>;
  dbSha256: string;
}

/** Recursively sort object keys and serialize — deterministic canonical JSON. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value), null, 2);
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Quote an identifier taken from sqlite_master for use in COUNT queries. */
export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

export interface SchemaMetadata {
  tables: string[];
  ftsTables: string[];
  ftsShadowTables: string[];
  indexes: string[];
  triggers: string[];
  triggerTables: Record<string, string>;
}

/** Names-only schema metadata: ordinary tables, FTS virtual tables + shadows, indexes, triggers. */
export function collectSchemaMetadata(db: Database.Database): SchemaMetadata {
  const master = db
    .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY name")
    .all() as SqliteMasterRow[];

  const ftsTables = master
    .filter((r) => r.type === "table" && /USING\s+fts5/i.test(r.sql ?? ""))
    .map((r) => r.name)
    .sort();

  const isFtsShadow = (name: string): boolean => ftsTables.some((fts) => name.startsWith(`${fts}_`));

  const tables = master
    .filter(
      (r) =>
        r.type === "table" &&
        !r.name.startsWith("sqlite_") &&
        !ftsTables.includes(r.name) &&
        !isFtsShadow(r.name),
    )
    .map((r) => r.name)
    .sort();

  const ftsShadowTables = master
    .filter((r) => r.type === "table" && isFtsShadow(r.name))
    .map((r) => r.name)
    .sort();

  const indexes = master
    .filter((r) => r.type === "index" && !r.name.startsWith("sqlite_"))
    .map((r) => r.name)
    .sort();

  const triggerRows = master.filter((r) => r.type === "trigger");
  const triggers = triggerRows.map((r) => r.name).sort();
  const triggerTables: Record<string, string> = {};
  for (const t of triggerRows.sort((a, b) => a.name.localeCompare(b.name))) {
    triggerTables[t.name] = t.tbl_name;
  }

  return { tables, ftsTables, ftsShadowTables, indexes, triggers, triggerTables };
}

/** COUNT(*) per ordinary table (no contents). */
export function collectRowCounts(db: Database.Database, tables: string[]): Record<string, number> {
  const rowCounts: Record<string, number> = {};
  for (const t of tables) {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM ${quoteIdent(t)}`).get() as { n: number };
    rowCounts[t] = row.n;
  }
  return rowCounts;
}

export function buildInventory(dbPath: string): Inventory {
  const abs = resolve(dbPath);
  if (!existsSync(abs)) throw new Error(`database file not found: ${basename(abs)}`);

  // Read-only, no mutation of the copy. fileMustExist prevents accidental creation.
  const db = new Database(abs, { readonly: true, fileMustExist: true });
  try {
    let integrity: string;
    try {
      integrity = (db.pragma("integrity_check", { simple: true }) as string) ?? "";
    } catch {
      // SQLite may throw (e.g. "database disk image is malformed") instead of
      // returning a non-ok row; both count as an integrity failure.
      integrity = "malformed";
    }
    if (integrity !== "ok") {
      throw new Error(`integrity_check failed: database copy is not intact (${basename(abs)})`);
    }

    const { tables, ftsTables, ftsShadowTables, indexes, triggers, triggerTables } =
      collectSchemaMetadata(db);
    const rowCounts = collectRowCounts(db, tables);

    const pageCount = db.pragma("page_count", { simple: true }) as number;
    const pageSize = db.pragma("page_size", { simple: true }) as number;
    const journalMode = db.pragma("journal_mode", { simple: true }) as string;
    const schemaVersion = db.pragma("schema_version", { simple: true }) as number;
    const userVersion = db.pragma("user_version", { simple: true }) as number;

    const walPath = `${abs}-wal`;
    const walSidecarBytes = existsSync(walPath) ? statSync(walPath).size : 0;

    return {
      database: {
        name: basename(abs),
        pathDigest: sha256Hex(abs).slice(0, 16),
        sizeBytes: statSync(abs).size,
        walSidecarBytes,
      },
      schema: { schemaVersion, userVersion },
      journalMode,
      integrityCheck: integrity,
      pageCount,
      pageSize,
      tables,
      ftsTables,
      ftsShadowTables,
      indexes,
      triggers,
      triggerTables,
      rowCounts,
      dbSha256: sha256Hex(readFileSync(abs)),
    };
  } finally {
    db.close();
  }
}

// CLI entry: `tsx scripts/rm2/inventory.ts <copied-db-path>` — prints canonical JSON.
const isCli = process.argv[1]?.endsWith("inventory.ts");
if (isCli) {
  const target = process.argv[2];
  if (!target) {
    console.error("usage: rm2:inventory -- <copied-db-path>");
    process.exit(2);
  }
  try {
    process.stdout.write(`${canonicalJson(buildInventory(target))}\n`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : "inventory failed");
    process.exit(1);
  }
}
