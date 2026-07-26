// RM-2 independent restore verification.
//
// Opens the restored copy with its OWN connection (never reusing the backup
// connection) and compares, against the source snapshot:
//   1. PRAGMA integrity_check on both sides;
//   2. schema inventory (tables, FTS objects, indexes, triggers + dependencies);
//   3. per-table row counts;
//   4. a logical content digest (SHA-256 over canonicalized rows, ordered by
//      rowid) — proving equal CONTENT without emitting any content.
//
// Read-only open note (from RM-0): a freshly restored copy sometimes cannot be
// opened with a strict read-only connection (e.g. WAL header present but no
// -shm/-wal sidecars on a non-writable location). We therefore open
// pragmatically: strict `readonly` first, then fall back to a plain open and
// record which mode was used in the report (`openMode`). The plain-open
// fallback may perform WAL recovery housekeeping but never alters logical
// content.
import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { createHash } from "node:crypto";
import {
  canonicalJson,
  collectRowCounts,
  collectSchemaMetadata,
  quoteIdent,
  sha256Hex,
  type SchemaMetadata,
} from "./inventory";

export interface RestoreVerifyReport {
  ok: boolean;
  source: { name: string; pathDigest: string };
  restored: { name: string; pathDigest: string };
  openMode: { source: string; restored: string };
  integrity: { source: string; restored: string };
  schemaMatch: boolean;
  rowCountsMatch: boolean;
  logicalDigestMatch: boolean;
  rowCounts: { source: Record<string, number>; restored: Record<string, number> };
  logicalDigest: { source: string; restored: string };
}

function openPragmatic(path: string): { db: Database.Database; mode: string } {
  try {
    return { db: new Database(path, { readonly: true, fileMustExist: true }), mode: "readonly" };
  } catch {
    // documented fallback for freshly restored copies (see header comment)
    return { db: new Database(path, { fileMustExist: true }), mode: "plain-fallback" };
  }
}

function integrityOf(db: Database.Database): string {
  try {
    return (db.pragma("integrity_check", { simple: true }) as string) ?? "";
  } catch {
    return "malformed";
  }
}

/**
 * Logical digest: SHA-256 over every ordinary table's rows (canonical JSON,
 * ordered by rowid), table names sorted. Contents are hashed in-process and
 * never returned.
 */
function logicalDigestOf(db: Database.Database, schema: SchemaMetadata): string {
  const hash = createHash("sha256");
  for (const table of schema.tables) {
    hash.update(`table:${table}\n`);
    const rows = db.prepare(`SELECT * FROM ${quoteIdent(table)} ORDER BY rowid`).all();
    for (const row of rows) {
      hash.update(canonicalJson(row));
      hash.update("\n");
    }
  }
  return hash.digest("hex");
}

export function restoreVerify(sourcePath: string, restoredPath: string): RestoreVerifyReport {
  const absSource = resolve(sourcePath);
  const absRestored = resolve(restoredPath);
  for (const p of [absSource, absRestored]) {
    if (!existsSync(p)) throw new Error(`database file not found: ${basename(p)}`);
  }

  const src = openPragmatic(absSource);
  const dst = openPragmatic(absRestored);
  try {
    const integrity = { source: integrityOf(src.db), restored: integrityOf(dst.db) };

    const srcSchema = collectSchemaMetadata(src.db);
    const dstSchema = collectSchemaMetadata(dst.db);
    const schemaMatch = canonicalJson(srcSchema) === canonicalJson(dstSchema);

    const rowCounts = {
      source: collectRowCounts(src.db, srcSchema.tables),
      restored: collectRowCounts(dst.db, dstSchema.tables),
    };
    const rowCountsMatch = canonicalJson(rowCounts.source) === canonicalJson(rowCounts.restored);

    const logicalDigest = {
      source: logicalDigestOf(src.db, srcSchema),
      restored: logicalDigestOf(dst.db, dstSchema),
    };
    const logicalDigestMatch = logicalDigest.source === logicalDigest.restored;

    return {
      ok:
        integrity.source === "ok" &&
        integrity.restored === "ok" &&
        schemaMatch &&
        rowCountsMatch &&
        logicalDigestMatch,
      source: { name: basename(absSource), pathDigest: sha256Hex(absSource).slice(0, 16) },
      restored: { name: basename(absRestored), pathDigest: sha256Hex(absRestored).slice(0, 16) },
      openMode: { source: src.mode, restored: dst.mode },
      integrity,
      schemaMatch,
      rowCountsMatch,
      logicalDigestMatch,
      rowCounts,
      logicalDigest,
    };
  } finally {
    src.db.close();
    dst.db.close();
  }
}

// CLI entry: `tsx scripts/rm2/restore-verify.ts <source-db> <restored-db>` — canonical JSON report.
const isCli = process.argv[1]?.endsWith("restore-verify.ts");
if (isCli) {
  const [source, restored] = process.argv.slice(2);
  if (!source || !restored) {
    console.error("usage: rm2:restore-verify -- <source-db> <restored-db>");
    process.exit(2);
  }
  try {
    const report = restoreVerify(source, restored);
    process.stdout.write(`${canonicalJson(report)}\n`);
    if (!report.ok) process.exit(1);
  } catch (err) {
    console.error(err instanceof Error ? err.message : "restore verification failed");
    process.exit(1);
  }
}
