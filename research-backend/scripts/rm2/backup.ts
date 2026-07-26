// RM-2 verified SQLite backup.
//
// Uses SQLite's ONLINE BACKUP API (better-sqlite3 `db.backup()`), NOT a raw
// file copy: a raw copy of the main db file misses pages still living in the
// -wal sidecar and can capture a torn state mid-write. The online backup API
// produces a consistent snapshot even while a writer connection is open.
//
// Output is committable, non-secret evidence: file basenames, path digests,
// sizes, page counts, and SHA-256 of the destination — never row contents,
// credentials, or absolute paths.
import Database from "better-sqlite3";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { canonicalJson, sha256Hex } from "./inventory";

export interface BackupResult {
  source: { name: string; pathDigest: string };
  dest: { name: string; pathDigest: string; sizeBytes: number; sha256: string };
  pagesTransferred: number;
  integrityCheck: string;
}

/**
 * Run an online backup of `srcPath` into `destPath`.
 *
 * @param conn optional already-open connection to the source database (e.g. a
 * live writer); when omitted, a temporary read-only connection is opened.
 * Refuses to overwrite an existing destination — the caller must never risk
 * clobbering the only good copy.
 */
export async function backupDatabase(
  srcPath: string,
  destPath: string,
  conn?: Database.Database,
): Promise<BackupResult> {
  const absSrc = resolve(srcPath);
  const absDest = resolve(destPath);
  if (!existsSync(absSrc)) throw new Error(`source database not found: ${basename(absSrc)}`);
  if (existsSync(absDest)) {
    throw new Error(`destination already exists, refusing to overwrite: ${basename(absDest)}`);
  }

  const ownConnection = !conn;
  const db = conn ?? new Database(absSrc, { readonly: true, fileMustExist: true });
  try {
    const progress = await db.backup(absDest);
    // verify the fresh backup before reporting success
    const check = new Database(absDest, { readonly: true, fileMustExist: true });
    let integrity: string;
    try {
      integrity = (check.pragma("integrity_check", { simple: true }) as string) ?? "";
    } catch {
      integrity = "malformed";
    } finally {
      check.close();
    }
    if (integrity !== "ok") {
      throw new Error(`backup produced a non-intact copy (integrity_check != ok): ${basename(absDest)}`);
    }

    return {
      source: { name: basename(absSrc), pathDigest: sha256Hex(absSrc).slice(0, 16) },
      dest: {
        name: basename(absDest),
        pathDigest: sha256Hex(absDest).slice(0, 16),
        sizeBytes: statSync(absDest).size,
        sha256: sha256Hex(readFileSync(absDest)),
      },
      pagesTransferred: progress.totalPages,
      integrityCheck: integrity,
    };
  } finally {
    if (ownConnection) db.close();
  }
}

// CLI entry: `tsx scripts/rm2/backup.ts <src-db> <dest-db>` — prints canonical JSON.
const isCli = process.argv[1]?.endsWith("backup.ts");
if (isCli) {
  const [src, dest] = process.argv.slice(2);
  if (!src || !dest) {
    console.error("usage: rm2:backup -- <src-db> <dest-db>");
    process.exit(2);
  }
  backupDatabase(src, dest)
    .then((result) => process.stdout.write(`${canonicalJson(result)}\n`))
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : "backup failed");
      process.exit(1);
    });
}
