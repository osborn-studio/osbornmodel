// RM-3A：队列表迁移的"零漂移"证明。
//
// 生产库当前持有 49 个 job / 255 个 section / 43 份 report / 425 条 corpus_doc，
// 其中 48 个 job 是 C0 割接时从 Mac 迁过来的历史集合。RM-3A 的 DDL 必须
// **只增不改**：既不改 jobs/sections/reports 的表结构，也不动其中任何一行。
//
// 证明手法沿用 scripts/rm2/reverse-sync.sh 的版本无关逻辑摘要：
// 逐个用户数据表、按 rowid 排序、固定分隔符 \x1f 导出后 sha256。
// 刻意不用 `.dump`（其文本格式随 sqlite3 版本变化，跨版本比对会假阴性）。
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { applyQueueSchema, revertQueueSchema } from "../src/queue/migrations";
import { createSqliteQueue } from "../src/queue/sqlite-queue";

const HISTORICAL_JOBS = 48;

let tmp: string;
let dbPath: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "rm3a-migration-"));
  dbPath = join(tmp, "research.db");
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

/** 版本无关的逻辑摘要：逐表、按 rowid 排序、\x1f 分隔后 sha256（reverse-sync.sh 同一公式）。 */
function logicalDigest(db: Db, tables: string[]): string {
  const h = createHash("sha256");
  for (const t of tables) {
    h.update(`T:${t}\n`);
    const rows = db.raw.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all() as Record<string, unknown>[];
    for (const row of rows) {
      h.update(Object.values(row).map((v) => (v === null ? "" : String(v))).join("\x1f"));
      h.update("\n");
    }
  }
  return h.digest("hex");
}

function schemaDigest(db: Db): string {
  const rows = db.raw
    .prepare("SELECT type, name, COALESCE(sql,'') AS sql FROM sqlite_master ORDER BY type, name")
    .all() as { type: string; name: string; sql: string }[];
  return createHash("sha256").update(rows.map((r) => `${r.type}:${r.name}:${r.sql}`).join("\n")).digest("hex");
}

function counts(db: Db): Record<string, number> {
  const one = (t: string) => (db.raw.prepare(`SELECT count(*) AS c FROM "${t}"`).get() as { c: number }).c;
  return { jobs: one("jobs"), sections: one("sections"), reports: one("reports") };
}

/** 造一个"割接前"的历史库：48 个 job（含 running/queued 中断态）+ section + report。 */
function seedHistorical(db: Db): void {
  for (let i = 0; i < HISTORICAL_JOBS; i++) {
    const job = db.createResearchJob("diligence", `历史公司 ${i}`, JSON.stringify({ company: `历史公司 ${i}`, i }));
    if (i % 5 === 0) {
      db.saveSection({
        job_id: job.id, idx: 0, title: `章节 ${i}`, draft_md: `正文 ${i}`,
        verify_status: "ok", verify_notes: null, citations_json: "[]",
      });
      db.saveReport(job.id, `<html>报告 ${i}</html>`);
    }
    // 刻意保留两条中断态（旧 failInterrupted 会把它们改写成 failed —— 新迁移绝不许动）
    if (i < HISTORICAL_JOBS - 2) db.updateJob(job.id, { status: "done", progress: 1 });
    else if (i === HISTORICAL_JOBS - 2) db.updateJob(job.id, { status: "running", stage: "research", progress: 3 });
  }
}

describe("RM-3A 迁移：对既有历史数据零漂移", () => {
  it(`应用队列 DDL 后，${HISTORICAL_JOBS} 条历史 job / section / report 的行数与内容摘要完全不变`, () => {
    const db = new Db(dbPath);
    seedHistorical(db);

    const before = {
      counts: counts(db),
      digest: logicalDigest(db, ["jobs", "sections", "reports"]),
      jobsDdl: (db.raw.prepare("SELECT sql FROM sqlite_master WHERE name='jobs'").get() as { sql: string }).sql,
    };
    expect(before.counts.jobs).toBe(HISTORICAL_JOBS);

    applyQueueSchema(db.raw);

    const after = {
      counts: counts(db),
      digest: logicalDigest(db, ["jobs", "sections", "reports"]),
      jobsDdl: (db.raw.prepare("SELECT sql FROM sqlite_master WHERE name='jobs'").get() as { sql: string }).sql,
    };
    expect(after.counts).toEqual(before.counts);
    expect(after.digest).toBe(before.digest);
    expect(after.jobsDdl).toBe(before.jobsDdl); // jobs 表结构一个字节没动
  });

  it("中断态（queued/running）历史行在迁移后依然是 queued/running —— 不再被硬失败", () => {
    const db = new Db(dbPath);
    seedHistorical(db);
    const interrupted = db.raw
      .prepare("SELECT id, status FROM jobs WHERE status IN ('queued','running') ORDER BY id")
      .all() as { id: string; status: string }[];
    expect(interrupted.length).toBe(2);

    applyQueueSchema(db.raw);

    const after = db.raw
      .prepare("SELECT id, status FROM jobs WHERE status IN ('queued','running') ORDER BY id")
      .all() as { id: string; status: string }[];
    expect(after).toEqual(interrupted);
  });

  it("迁移是幂等的：连续应用两次，schema 摘要与数据摘要都不变", () => {
    const db = new Db(dbPath);
    seedHistorical(db);
    applyQueueSchema(db.raw);
    const schema1 = schemaDigest(db);
    const data1 = logicalDigest(db, ["jobs", "sections", "reports"]);

    expect(() => applyQueueSchema(db.raw)).not.toThrow();
    applyQueueSchema(db.raw); // 第三次也无害

    expect(schemaDigest(db)).toBe(schema1);
    expect(logicalDigest(db, ["jobs", "sections", "reports"])).toBe(data1);
  });

  it("迁移只做增量：只新增 job_queue 及其索引，不新增/删除/改写任何既有对象", () => {
    const db = new Db(dbPath);
    seedHistorical(db);
    const objectsBefore = new Map(
      (db.raw.prepare("SELECT name, COALESCE(sql,'') AS sql FROM sqlite_master").all() as {
        name: string; sql: string;
      }[]).map((r) => [r.name, r.sql]),
    );

    applyQueueSchema(db.raw);

    const objectsAfter = new Map(
      (db.raw.prepare("SELECT name, COALESCE(sql,'') AS sql FROM sqlite_master").all() as {
        name: string; sql: string;
      }[]).map((r) => [r.name, r.sql]),
    );
    for (const [name, sql] of objectsBefore) {
      expect(objectsAfter.get(name), `既有对象 ${name} 被改动`).toBe(sql);
    }
    const added = [...objectsAfter.keys()].filter((n) => !objectsBefore.has(n)).sort();
    // 允许的新增：job_queue 本表、显式的 idx_job_queue_* 索引，
    // 以及 SQLite 为 job_id 主键自动建的 sqlite_autoindex_job_queue_*。
    const allowed = (n: string) =>
      n === "job_queue" || n.startsWith("idx_job_queue") || n.startsWith("sqlite_autoindex_job_queue");
    expect(added.filter((n) => !allowed(n)), `迁移新增了预期之外的对象：${added.join(",")}`).toEqual([]);
    expect(added).toContain("job_queue");
  });

  it("迁移可逆：revert 之后 schema 摘要与迁移前逐字节一致", () => {
    const db = new Db(dbPath);
    seedHistorical(db);
    const schema0 = schemaDigest(db);
    const data0 = logicalDigest(db, ["jobs", "sections", "reports"]);

    applyQueueSchema(db.raw);
    expect(schemaDigest(db)).not.toBe(schema0);

    revertQueueSchema(db.raw);
    expect(schemaDigest(db)).toBe(schema0);
    expect(logicalDigest(db, ["jobs", "sections", "reports"])).toBe(data0);
    // revert 幂等：对没有队列表的库再 revert 一次也不抛
    expect(() => revertQueueSchema(db.raw)).not.toThrow();
  });

  it("经 createSqliteQueue 正常启动（真实组合路径）同样零漂移", () => {
    const db = new Db(dbPath);
    seedHistorical(db);
    const digest0 = logicalDigest(db, ["jobs", "sections", "reports"]);
    const counts0 = counts(db);

    createSqliteQueue(db);
    createSqliteQueue(db); // 二次启动（重启）同样无害

    expect(logicalDigest(db, ["jobs", "sections", "reports"])).toBe(digest0);
    expect(counts(db)).toEqual(counts0);
  });

  it("队列表与业务表解耦：写入队列条目不改动 jobs/sections/reports 任何一行", () => {
    const db = new Db(dbPath);
    seedHistorical(db);
    const digest0 = logicalDigest(db, ["jobs", "sections", "reports"]);

    const q = createSqliteQueue(db);
    q.enqueue({ jobId: "brand-new", payload: "{}" });
    const lease = q.claim("w", 10_000)!;
    q.heartbeat(lease.leaseId, 10_000);
    q.complete(lease.leaseId);

    expect(logicalDigest(db, ["jobs", "sections", "reports"])).toBe(digest0);
  });
});
