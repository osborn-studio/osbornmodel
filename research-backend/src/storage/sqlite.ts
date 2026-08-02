// RM-2 Task 2（plan §6 Step 2）：JobStorage 端口的 SQLite 实现。
// 本文件是 src/ 里唯一【值导入】better-sqlite3 的位置，也是 raw 句柄的唯一来源。
// 句柄的合法消费者共三处（都只做 type-only 导入）：
//   1) providers/search/sqlite-corpus.ts —— FTS5 研究沉淀库（RM-2）
//   2) queue/sqlite-queue.ts + queue/migrations.ts —— 持久化任务队列（RM-3A）
// 三者复用同一个连接，满足 ADR-RM-003 的单写者约束。
// 启动 ABI 门禁 abi-check.ts 出于 dlopen 验证需要单独引用驱动，见 ledger 记录的允许例外。
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { FreshDataRunInput, FreshDataRunRow, JobPatch, JobRow, JobStorage, SectionRow } from "./port";

export class SqliteJobStorage implements JobStorage {
  private d: Database.Database;

  /**
   * 底层 better-sqlite3 句柄。仅限两类消费者：
   * 1) providers/search/sqlite-corpus.ts 的 createSqliteCorpus 与
   *    queue/sqlite-queue.ts 的 createSqliteQueue —— 复用同一连接，
   *    避免同一文件被打开两次（单写者约束）；
   * 2) 测试夹具（tests/helpers）。
   * 业务代码不得触碰；CI 侧由 plan §6 Step 3 的 rg 检查兜底。
   */
  get raw(): Database.Database {
    return this.d;
  }

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.d = new Database(path);
    this.d.pragma("journal_mode = WAL");
    this.d.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY,
        owner_id TEXT,
        company TEXT NOT NULL,
        notes TEXT,
        task_type TEXT NOT NULL DEFAULT 'diligence',
        input_json TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        stage TEXT,
        progress INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sections (
        job_id TEXT NOT NULL,
        idx INTEGER NOT NULL,
        title TEXT NOT NULL,
        draft_md TEXT,
        verify_status TEXT,
        verify_notes TEXT,
        citations_json TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY (job_id, idx)
      );
      CREATE TABLE IF NOT EXISTS reports (
        job_id TEXT PRIMARY KEY,
        html TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS fresh_data_runs (
        id TEXT PRIMARY KEY,
        owner_id TEXT,
        entity TEXT NOT NULL,
        query TEXT NOT NULL,
        fields_json TEXT NOT NULL,
        provider TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('fresh','empty','degraded')),
        degradation_reason TEXT CHECK (degradation_reason IN ('SEARCH_NOT_CONFIGURED','SEARCH_FAILED') OR degradation_reason IS NULL),
        facts_json TEXT NOT NULL,
        attempted_at TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        CHECK (
          (status = 'degraded' AND degradation_reason IS NOT NULL)
          OR (status IN ('fresh','empty') AND degradation_reason IS NULL)
        )
      );
      CREATE INDEX IF NOT EXISTS fresh_data_runs_entity_time_idx
        ON fresh_data_runs (entity, completed_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS fresh_data_runs_owner_time_idx
        ON fresh_data_runs (owner_id, completed_at DESC, id DESC);
    `);
    for (const col of ["task_type TEXT NOT NULL DEFAULT 'diligence'", "input_json TEXT", "owner_id TEXT"]) {
      try { this.d.exec(`ALTER TABLE jobs ADD COLUMN ${col}`); } catch { /* 已存在 */ }
    }
  }

  createResearchJob(taskType: string, title: string, inputJson: string, ownerId: string | null = null): JobRow {
    const now = new Date().toISOString();
    const row: JobRow = {
      id: randomUUID(), owner_id: ownerId, company: title, notes: null,
      task_type: taskType, input_json: inputJson,
      status: "queued", stage: null, progress: 0, error: null,
      created_at: now, updated_at: now,
    };
    this.d.prepare(
      `INSERT INTO jobs (id, owner_id, company, notes, task_type, input_json, status, stage, progress, error, created_at, updated_at)
       VALUES (@id, @owner_id, @company, @notes, @task_type, @input_json, @status, @stage, @progress, @error, @created_at, @updated_at)`,
    ).run(row);
    return row;
  }

  createJob(company: string, notes?: string): JobRow {
    return this.createResearchJob("diligence", company, JSON.stringify({ company, notes: notes ?? undefined }));
  }

  getJob(id: string): JobRow | undefined {
    return this.d.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | undefined;
  }

  listJobs(taskType?: string, limit = 50, ownerId?: string): JobRow[] {
    if (taskType && ownerId) return this.d.prepare("SELECT * FROM jobs WHERE task_type = ? AND owner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?").all(taskType, ownerId, limit) as JobRow[];
    if (taskType) return this.d.prepare("SELECT * FROM jobs WHERE task_type = ? ORDER BY created_at DESC, id DESC LIMIT ?").all(taskType, limit) as JobRow[];
    if (ownerId) return this.d.prepare("SELECT * FROM jobs WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT ?").all(ownerId, limit) as JobRow[];
    return this.d.prepare("SELECT * FROM jobs ORDER BY created_at DESC, id DESC LIMIT ?").all(limit) as JobRow[];
  }

  listUnfinishedJobs(): JobRow[] {
    // 刻意无 LIMIT：对账必须看到全部僵尸任务。表规模是"半年 49 行"量级。
    return this.d
      .prepare("SELECT * FROM jobs WHERE status IN ('queued','running') ORDER BY created_at ASC, id ASC")
      .all() as JobRow[];
  }

  updateJob(id: string, patch: JobPatch): void {
    const cur = this.getJob(id);
    if (!cur) return;
    const next = { ...cur, ...patch, updated_at: new Date().toISOString() };
    this.d.prepare(
      "UPDATE jobs SET status=@status, stage=@stage, progress=@progress, error=@error, updated_at=@updated_at WHERE id=@id",
    ).run(next);
  }

  saveSection(s: SectionRow): void {
    this.d.prepare(
      `INSERT INTO sections (job_id, idx, title, draft_md, verify_status, verify_notes, citations_json)
       VALUES (@job_id, @idx, @title, @draft_md, @verify_status, @verify_notes, @citations_json)
       ON CONFLICT(job_id, idx) DO UPDATE SET
         title=@title, draft_md=@draft_md, verify_status=@verify_status,
         verify_notes=@verify_notes, citations_json=@citations_json`,
    ).run(s);
  }

  listSections(jobId: string): SectionRow[] {
    return this.d.prepare("SELECT * FROM sections WHERE job_id = ? ORDER BY idx").all(jobId) as SectionRow[];
  }

  saveReport(jobId: string, html: string): void {
    this.d.prepare(
      `INSERT INTO reports (job_id, html, created_at) VALUES (?, ?, ?)
       ON CONFLICT(job_id) DO UPDATE SET html=excluded.html, created_at=excluded.created_at`,
    ).run(jobId, html, new Date().toISOString());
  }

  getReport(jobId: string): string | undefined {
    const row = this.d.prepare("SELECT html FROM reports WHERE job_id = ?").get(jobId) as { html: string } | undefined;
    return row?.html;
  }

  saveFreshDataRun(input: FreshDataRunInput): FreshDataRunRow {
    const row: FreshDataRunRow = { id: randomUUID(), ...input };
    this.d.prepare(
      `INSERT INTO fresh_data_runs
       (id, owner_id, entity, query, fields_json, provider, status, degradation_reason, facts_json, attempted_at, completed_at)
       VALUES (@id, @owner_id, @entity, @query, @fields_json, @provider, @status, @degradation_reason, @facts_json, @attempted_at, @completed_at)`,
    ).run(row);
    return row;
  }

  listFreshDataRuns(entity?: string, limit = 50): FreshDataRunRow[] {
    if (entity) {
      return this.d.prepare(
        "SELECT * FROM fresh_data_runs WHERE entity = ? ORDER BY completed_at DESC, id DESC LIMIT ?",
      ).all(entity, limit) as FreshDataRunRow[];
    }
    return this.d.prepare(
      "SELECT * FROM fresh_data_runs ORDER BY completed_at DESC, id DESC LIMIT ?",
    ).all(limit) as FreshDataRunRow[];
  }

  /**
   * 写事务。用 BEGIN IMMEDIATE：写锁在事务一开始就到手，
   * 事务内的"先读后写"不存在 TOCTOU 窗口（与队列认领同一套推理）。
   * better-sqlite3 在已有事务内会自动退化为 savepoint，因此可安全嵌套。
   */
  transaction<T>(fn: () => T): T {
    const tx = this.d.transaction(fn);
    return this.d.inTransaction ? tx() : tx.immediate();
  }

  /** 端口健康检查：连接可用（SELECT 1 成功）才返回；失败让异常向上抛。 */
  health(): { ok: true; backend: "sqlite" } {
    this.d.prepare("SELECT 1").get();
    return { ok: true, backend: "sqlite" };
  }
}
