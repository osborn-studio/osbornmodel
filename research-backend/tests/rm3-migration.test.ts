import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrateSqliteToPostgres } from "../scripts/rm3/migrate-sqlite-to-postgres";
import { createSqliteCorpus } from "../src/providers/search/sqlite-corpus";
import { createSqliteQueue } from "../src/queue/sqlite-queue";
import { SqliteJobStorage } from "../src/storage/sqlite";

const connectionString = process.env.RM3_MIGRATION_TEST_URL;
const suite = connectionString ? describe : describe.skip;

suite("RM-3B SQLite to PostgreSQL migration", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString, max: 2 });
    if (process.env.RM3_POSTGRES_SCHEMA_READY !== "1") {
      await pool.query(readFileSync(resolve("migrations/postgres/0001_research_schema.sql"), "utf8"));
    }
  });

  beforeEach(async () => {
    await pool.query(
      "DELETE FROM research.job_queue; DELETE FROM research.sections; DELETE FROM research.reports; DELETE FROM research.fresh_data_runs; DELETE FROM research.corpus_docs; DELETE FROM research.jobs;",
    );
  });

  afterAll(async () => {
    await pool?.query(
      "DELETE FROM research.job_queue; DELETE FROM research.sections; DELETE FROM research.reports; DELETE FROM research.fresh_data_runs; DELETE FROM research.corpus_docs; DELETE FROM research.jobs;",
    );
    await pool?.end();
  });

  it("moves all six tables atomically, preserves logical digests, and refuses a non-empty target", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "rm3-migration-test-"));
    const sqlitePath = join(tempDir, "source.sqlite");
    const storage = new SqliteJobStorage(sqlitePath);
    try {
      const corpus = createSqliteCorpus(storage);
      const queue = createSqliteQueue(storage, { now: () => 1_700_000_000_000 });
      const job = storage.createResearchJob("diligence", "迁移样本", '{"company":"迁移样本"}', "owner-a");
      storage.updateJob(job.id, { status: "running", stage: "research", progress: 2 });
      storage.saveSection({
        job_id: job.id, idx: 0, title: "概览", draft_md: "内容", verify_status: "verified",
        verify_notes: null, citations_json: "[]",
      });
      storage.saveReport(job.id, "<html>migration</html>");
      storage.saveFreshDataRun({
        owner_id: "owner-a", entity: "迁移样本", query: "迁移 样本", fields_json: "[]", provider: "test",
        status: "fresh", degradation_reason: null, facts_json: "[]",
        attempted_at: "2026-08-03T00:00:00.000Z", completed_at: "2026-08-03T00:00:01.000Z",
      });
      corpus.ingest(
        [{ title: "迁移语料", url: "https://rm3.invalid/migration", snippet: "中英\u0000mixed corpus", sourceType: "web", provider: "test" }],
        "迁移",
      );
      queue.enqueue({ jobId: job.id, payload: job.input_json!, idempotencyKey: "migration-key" });
      expect(queue.claim("migration-worker", 10_000)).toBeDefined();
      storage.raw.pragma("wal_checkpoint(TRUNCATE)");

      const report = await migrateSqliteToPostgres(sqlitePath, pool);
      expect(report.verdict).toBe("PASS");
      expect(report.counts).toMatchObject({
        jobs: 1, sections: 1, reports: 1, fresh_data_runs: 1, corpus_docs: 1, job_queue: 1,
      });
      expect(report.source.textTransform).toMatchObject({
        strategy: "NUL_TO_SYMBOL_FOR_NULL_U+2400", affectedCells: 1, nulCharacters: 1,
        columns: { "corpus_docs.snippet": 1 }, sentinelCollisionCheck: "PASS", reversible: true,
      });
      await expect(migrateSqliteToPostgres(sqlitePath, pool)).rejects.toThrow("target is not empty");
    } finally {
      storage.raw.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("records an older source without fresh_data_runs as an intentional empty table", async () => {
    const tempDir = mkdtempSync(join(tmpdir(), "rm3-migration-legacy-test-"));
    const sqlitePath = join(tempDir, "legacy.sqlite");
    const storage = new SqliteJobStorage(sqlitePath);
    try {
      createSqliteCorpus(storage);
      createSqliteQueue(storage);
      storage.createResearchJob("diligence", "旧生产样本", "{}");
      storage.raw.exec("DROP TABLE fresh_data_runs");
      storage.raw.exec("ALTER TABLE jobs DROP COLUMN owner_id");
      storage.raw.pragma("wal_checkpoint(TRUNCATE)");

      const report = await migrateSqliteToPostgres(sqlitePath, pool);
      expect(report.source.absentTables).toEqual(["fresh_data_runs"]);
      expect(report.source.absentColumns).toEqual({ jobs: ["owner_id"] });
      expect(report.counts.fresh_data_runs).toBe(0);
    } finally {
      storage.raw.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
