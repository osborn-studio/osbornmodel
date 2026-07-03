import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type JobStatus = "queued" | "running" | "done" | "failed";

export interface JobRow {
  id: string;
  company: string;
  notes: string | null;
  task_type: string;
  input_json: string | null;
  status: JobStatus;
  stage: string | null;
  progress: number;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface SectionRow {
  job_id: string;
  idx: number;
  title: string;
  draft_md: string | null;
  verify_status: string | null;
  verify_notes: string | null;
  citations_json: string;
}

export class Db {
  private d: Database.Database;

  /** 暴露底层 better-sqlite3 句柄，供 ResearchStore 等复用同一连接（避免重复打开文件）。 */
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
    `);
    for (const col of ["task_type TEXT NOT NULL DEFAULT 'diligence'", "input_json TEXT"]) {
      try { this.d.exec(`ALTER TABLE jobs ADD COLUMN ${col}`); } catch { /* 已存在 */ }
    }
  }

  createResearchJob(taskType: string, title: string, inputJson: string): JobRow {
    const now = new Date().toISOString();
    const row: JobRow = {
      id: randomUUID(), company: title, notes: null,
      task_type: taskType, input_json: inputJson,
      status: "queued", stage: null, progress: 0, error: null,
      created_at: now, updated_at: now,
    };
    this.d.prepare(
      `INSERT INTO jobs (id, company, notes, task_type, input_json, status, stage, progress, error, created_at, updated_at)
       VALUES (@id, @company, @notes, @task_type, @input_json, @status, @stage, @progress, @error, @created_at, @updated_at)`,
    ).run(row);
    return row;
  }

  createJob(company: string, notes?: string): JobRow {
    return this.createResearchJob("diligence", company, JSON.stringify({ company, notes: notes ?? undefined }));
  }

  getJob(id: string): JobRow | undefined {
    return this.d.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | undefined;
  }

  listJobs(taskType?: string, limit = 50): JobRow[] {
    if (taskType) {
      return this.d.prepare("SELECT * FROM jobs WHERE task_type = ? ORDER BY created_at DESC, id DESC LIMIT ?").all(taskType, limit) as JobRow[];
    }
    return this.d.prepare("SELECT * FROM jobs ORDER BY created_at DESC, id DESC LIMIT ?").all(limit) as JobRow[];
  }

  updateJob(id: string, patch: Partial<Pick<JobRow, "status" | "stage" | "progress" | "error">>): void {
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

  /** 服务重启时调用：中断态任务直接判失败（用户可重新提交） */
  failInterrupted(): void {
    this.d.prepare(
      "UPDATE jobs SET status='failed', error='服务重启，任务中断，请重新提交', updated_at=? WHERE status IN ('queued','running')",
    ).run(new Date().toISOString());
  }
}
