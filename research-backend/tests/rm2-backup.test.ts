// RM-2 Task 1: verified SQLite backup (online backup API) + independent restore verification.
import Database from "better-sqlite3";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backupDatabase } from "../scripts/rm2/backup";
import { canonicalJson } from "../scripts/rm2/inventory";
import { restoreVerify } from "../scripts/rm2/restore-verify";
import { LEAK_MARKERS, createFixtureDb } from "./helpers/rm2-fixture";

let dir: string;
let srcPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rm2-bak-"));
  srcPath = join(dir, "source-research.db");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("rm2 backup", () => {
  it("uses the online backup API: captures WAL content while the writer connection is still open", async () => {
    const { db, counts } = createFixtureDb(srcPath);
    // WAL mode + connection still open: recent writes live in source-research.db-wal.
    // A raw file copy of the main db file would MISS these rows; the SQLite
    // online backup API must include them.
    expect(db.raw.pragma("journal_mode", { simple: true })).toBe("wal");
    const destPath = join(dir, "backup.db");
    const result = await backupDatabase(srcPath, destPath, db.raw);
    // writer stays open during backup (online, not offline copy)
    db.raw.prepare("SELECT COUNT(*) AS n FROM jobs").get();
    db.raw.close();

    expect(existsSync(destPath)).toBe(true);
    const restored = new Database(destPath, { readonly: true, fileMustExist: true });
    expect(restored.pragma("integrity_check", { simple: true })).toBe("ok");
    const jobs = restored.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number };
    const corpus = restored.prepare("SELECT COUNT(*) AS n FROM corpus_docs").get() as { n: number };
    restored.close();
    expect(jobs.n).toBe(counts.jobs);
    expect(corpus.n).toBe(counts.corpus_docs);

    // result evidence is non-secret: no absolute paths, no fixture content
    const serialized = canonicalJson(result);
    expect(serialized).not.toContain(dir);
    expect(serialized).not.toContain(homedir());
    for (const marker of Object.values(LEAK_MARKERS)) {
      expect(serialized).not.toContain(marker);
    }
    expect(result.dest.name).toBe("backup.db");
    expect(result.dest.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.pagesTransferred).toBeGreaterThan(0);
  });

  it("refuses to overwrite an existing destination", async () => {
    const { db } = createFixtureDb(srcPath);
    db.raw.close();
    const destPath = join(dir, "backup.db");
    await backupDatabase(srcPath, destPath);
    await expect(backupDatabase(srcPath, destPath)).rejects.toThrow(/exist/i);
  });
});

describe("rm2 restore-verify", () => {
  it("verifies a restored copy independently: integrity, schema inventory, row counts, logical digest", async () => {
    const { db } = createFixtureDb(srcPath);
    db.raw.close();
    const destPath = join(dir, "restored.db");
    await backupDatabase(srcPath, destPath);

    const report = restoreVerify(srcPath, destPath);
    expect(report.ok).toBe(true);
    expect(report.integrity.source).toBe("ok");
    expect(report.integrity.restored).toBe("ok");
    expect(report.schemaMatch).toBe(true);
    expect(report.rowCountsMatch).toBe(true);
    expect(report.logicalDigestMatch).toBe(true);
    expect(report.logicalDigest.source).toMatch(/^[0-9a-f]{64}$/);
    expect(report.logicalDigest.source).toBe(report.logicalDigest.restored);

    // report is committable evidence: zero content or absolute-path leakage
    const serialized = canonicalJson(report);
    expect(serialized).not.toContain(dir);
    expect(serialized).not.toContain(homedir());
    for (const marker of Object.values(LEAK_MARKERS)) {
      expect(serialized).not.toContain(marker);
    }
  });

  it("fails when the restored copy diverges from the source", async () => {
    const { db } = createFixtureDb(srcPath);
    db.raw.close();
    const destPath = join(dir, "restored.db");
    await backupDatabase(srcPath, destPath);

    // tamper with the restored copy: add one extra row
    const tamper = new Database(destPath);
    tamper
      .prepare(
        "INSERT INTO corpus_docs (url, title, snippet, topic, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run("https://example.invalid/tampered", "t", "t", "t", "2026-01-03T00:00:00.000Z");
    tamper.close();

    const report = restoreVerify(srcPath, destPath);
    expect(report.ok).toBe(false);
    expect(report.rowCountsMatch).toBe(false);
  });
});
