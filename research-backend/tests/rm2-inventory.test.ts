// RM-2 Task 1: safe database inventory (metadata + counts only, zero content leakage).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildInventory, canonicalJson } from "../scripts/rm2/inventory";
import { LEAK_MARKERS, createFixtureDb } from "./helpers/rm2-fixture";

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rm2-inv-"));
  dbPath = join(dir, "fixture-research.db");
  const { db } = createFixtureDb(dbPath);
  db.raw.close(); // checkpoint + quiesce: inventory operates on a copied, closed db
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("rm2 inventory", () => {
  it("reports schema version, tables, indexes, triggers, FTS objects, row counts, pages and db sha256", () => {
    const inv = buildInventory(dbPath);

    expect(inv.schema.schemaVersion).toBeGreaterThan(0);
    expect(typeof inv.schema.userVersion).toBe("number");

    expect(inv.tables).toContain("jobs");
    expect(inv.tables).toContain("sections");
    expect(inv.tables).toContain("reports");
    expect(inv.tables).toContain("corpus_docs");

    expect(inv.ftsTables).toContain("corpus_fts");
    // FTS5 shadow tables must be identified as FTS-owned, not ordinary tables
    expect(inv.ftsShadowTables).toContain("corpus_fts_data");
    expect(inv.tables).not.toContain("corpus_fts_data");

    expect(inv.triggers).toEqual(
      expect.arrayContaining(["corpus_docs_ai", "corpus_docs_ad", "corpus_docs_au"]),
    );
    // trigger dependencies: each trigger records the table it fires on
    for (const t of ["corpus_docs_ai", "corpus_docs_ad", "corpus_docs_au"]) {
      expect(inv.triggerTables[t]).toBe("corpus_docs");
    }

    expect(Array.isArray(inv.indexes)).toBe(true);

    expect(inv.rowCounts.jobs).toBe(2);
    expect(inv.rowCounts.sections).toBe(1);
    expect(inv.rowCounts.reports).toBe(1);
    expect(inv.rowCounts.corpus_docs).toBe(2);

    expect(inv.pageCount).toBeGreaterThan(0);
    expect(inv.pageSize).toBeGreaterThan(0);
    expect(inv.dbSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(inv.integrityCheck).toBe("ok");
    expect(inv.journalMode).toBeTruthy();
  });

  it("excludes row contents, credentials, report HTML, corpus text and absolute home paths", () => {
    const inv = buildInventory(dbPath);
    const serialized = canonicalJson(inv);

    for (const marker of Object.values(LEAK_MARKERS)) {
      expect(serialized).not.toContain(marker);
    }
    // no absolute private paths: neither the temp dir nor the home dir may appear
    expect(serialized).not.toContain(dir);
    expect(serialized).not.toContain(homedir());
    // database is referenced by basename + digest only
    expect(inv.database.name).toBe("fixture-research.db");
    expect(inv.database.pathDigest).toMatch(/^[0-9a-f]{16}$/);
  });

  it("emits canonical JSON with deterministic key order", () => {
    const a = canonicalJson(buildInventory(dbPath));
    const b = canonicalJson(buildInventory(dbPath));
    expect(a).toBe(b);
    // keys sorted at every level
    const parsed = JSON.parse(a) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual([...Object.keys(parsed)].sort());
    const rowCounts = parsed.rowCounts as Record<string, unknown>;
    expect(Object.keys(rowCounts)).toEqual([...Object.keys(rowCounts)].sort());
  });

  it("fails when PRAGMA integrity_check is not ok", () => {
    // corrupt the copied db: overwrite an entire page (SQLite has no page
    // checksums, so structural page corruption is what integrity_check detects)
    const buf = readFileSync(dbPath);
    const rawPageSize = buf.readUInt16BE(16);
    const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
    buf.fill(0xff, pageSize, Math.min(pageSize * 2, buf.length));
    const corruptPath = join(dir, "corrupt.db");
    writeFileSync(corruptPath, buf);
    expect(() => buildInventory(corruptPath)).toThrow(/integrity/i);
  });

  it("opens the database strictly read-only", () => {
    const before = readFileSync(dbPath);
    buildInventory(dbPath);
    const after = readFileSync(dbPath);
    expect(Buffer.compare(before, after)).toBe(0);
  });
});
