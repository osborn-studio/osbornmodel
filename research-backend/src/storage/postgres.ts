import { randomUUID } from "node:crypto";
import type {
  AsyncJobStorage,
  FreshDataRunInput,
  FreshDataRunRow,
  JobPatch,
  JobRow,
  SectionRow,
} from "./port";
import { asIso, type PgExecutor } from "../postgres/client";

interface PgJobRow extends Omit<JobRow, "created_at" | "updated_at"> {
  created_at: string | Date;
  updated_at: string | Date;
}

interface PgFreshDataRunRow extends Omit<FreshDataRunRow, "attempted_at" | "completed_at"> {
  attempted_at: string | Date;
  completed_at: string | Date;
}

const mapJob = (row: PgJobRow): JobRow => ({
  ...row,
  created_at: asIso(row.created_at),
  updated_at: asIso(row.updated_at),
});

const mapFreshRun = (row: PgFreshDataRunRow): FreshDataRunRow => ({
  ...row,
  attempted_at: asIso(row.attempted_at),
  completed_at: asIso(row.completed_at),
});

export class PostgresJobStorage implements AsyncJobStorage {
  constructor(private readonly db: PgExecutor) {}

  async createResearchJob(
    taskType: string,
    title: string,
    inputJson: string,
    ownerId: string | null = null,
  ): Promise<JobRow> {
    const now = new Date().toISOString();
    const row: JobRow = {
      id: randomUUID(),
      owner_id: ownerId,
      company: title,
      notes: null,
      task_type: taskType,
      input_json: inputJson,
      status: "queued",
      stage: null,
      progress: 0,
      error: null,
      created_at: now,
      updated_at: now,
    };
    await this.insertJob(row);
    return row;
  }

  async insertJob(row: JobRow): Promise<void> {
    await this.db.query(
      `INSERT INTO research.jobs
       (id, owner_id, company, notes, task_type, input_json, status, stage, progress, error, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        row.id, row.owner_id, row.company, row.notes, row.task_type, row.input_json,
        row.status, row.stage, row.progress, row.error, row.created_at, row.updated_at,
      ],
    );
  }

  async createJob(company: string, notes?: string): Promise<JobRow> {
    return this.createResearchJob("diligence", company, JSON.stringify({ company, notes: notes ?? undefined }));
  }

  async getJob(id: string): Promise<JobRow | undefined> {
    const result = await this.db.query<PgJobRow>("SELECT * FROM research.jobs WHERE id = $1", [id]);
    return result.rows[0] ? mapJob(result.rows[0]) : undefined;
  }

  async listJobs(taskType?: string, limit = 50, ownerId?: string): Promise<JobRow[]> {
    const safeLimit = Math.max(1, Math.min(1_000, limit));
    const clauses: string[] = [];
    const values: unknown[] = [];
    if (taskType) {
      values.push(taskType);
      clauses.push(`task_type = $${values.length}`);
    }
    if (ownerId) {
      values.push(ownerId);
      clauses.push(`owner_id = $${values.length}`);
    }
    values.push(safeLimit);
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const result = await this.db.query<PgJobRow>(
      `SELECT * FROM research.jobs ${where} ORDER BY created_at DESC, id DESC LIMIT $${values.length}`,
      values,
    );
    return result.rows.map(mapJob);
  }

  async listUnfinishedJobs(): Promise<JobRow[]> {
    const result = await this.db.query<PgJobRow>(
      "SELECT * FROM research.jobs WHERE status IN ('queued','running') ORDER BY created_at ASC, id ASC",
    );
    return result.rows.map(mapJob);
  }

  async updateJob(id: string, patch: JobPatch): Promise<void> {
    const values: unknown[] = [id];
    const assignments: string[] = [];
    const add = (column: "status" | "stage" | "progress" | "error", value: unknown): void => {
      if (value === undefined) return;
      values.push(value);
      assignments.push(`${column}=$${values.length}`);
    };
    add("status", patch.status);
    add("stage", patch.stage);
    add("progress", patch.progress);
    add("error", patch.error);
    assignments.push("updated_at=clock_timestamp()");
    await this.db.query(`UPDATE research.jobs SET ${assignments.join(",")} WHERE id=$1`, values);
  }

  async saveSection(section: SectionRow): Promise<void> {
    await this.db.query(
      `INSERT INTO research.sections
       (job_id, idx, title, draft_md, verify_status, verify_notes, citations_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (job_id, idx) DO UPDATE SET
         title=excluded.title, draft_md=excluded.draft_md,
         verify_status=excluded.verify_status, verify_notes=excluded.verify_notes,
         citations_json=excluded.citations_json`,
      [
        section.job_id, section.idx, section.title, section.draft_md,
        section.verify_status, section.verify_notes, section.citations_json,
      ],
    );
  }

  async listSections(jobId: string): Promise<SectionRow[]> {
    const result = await this.db.query<SectionRow>(
      "SELECT job_id::text, idx, title, draft_md, verify_status, verify_notes, citations_json FROM research.sections WHERE job_id=$1 ORDER BY idx",
      [jobId],
    );
    return result.rows;
  }

  async saveReport(jobId: string, html: string): Promise<void> {
    await this.db.query(
      `INSERT INTO research.reports (job_id, html, created_at)
       VALUES ($1,$2,clock_timestamp())
       ON CONFLICT (job_id) DO UPDATE SET html=excluded.html, created_at=excluded.created_at`,
      [jobId, html],
    );
  }

  async getReport(jobId: string): Promise<string | undefined> {
    const result = await this.db.query<{ html: string }>(
      "SELECT html FROM research.reports WHERE job_id=$1",
      [jobId],
    );
    return result.rows[0]?.html;
  }

  async saveFreshDataRun(input: FreshDataRunInput): Promise<FreshDataRunRow> {
    const row: FreshDataRunRow = { id: randomUUID(), ...input };
    await this.db.query(
      `INSERT INTO research.fresh_data_runs
       (id, owner_id, entity, query, fields_json, provider, status, degradation_reason,
        facts_json, attempted_at, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        row.id, row.owner_id, row.entity, row.query, row.fields_json, row.provider,
        row.status, row.degradation_reason, row.facts_json, row.attempted_at, row.completed_at,
      ],
    );
    return row;
  }

  async listFreshDataRuns(entity?: string, limit = 50): Promise<FreshDataRunRow[]> {
    const safeLimit = Math.max(1, Math.min(1_000, limit));
    const result = entity
      ? await this.db.query<PgFreshDataRunRow>(
          "SELECT * FROM research.fresh_data_runs WHERE entity=$1 ORDER BY completed_at DESC, id DESC LIMIT $2",
          [entity, safeLimit],
        )
      : await this.db.query<PgFreshDataRunRow>(
          "SELECT * FROM research.fresh_data_runs ORDER BY completed_at DESC, id DESC LIMIT $1",
          [safeLimit],
        );
    return result.rows.map(mapFreshRun);
  }

  async health(): Promise<{ ok: true; backend: "postgres" }> {
    await this.db.query("SELECT 1");
    return { ok: true, backend: "postgres" };
  }
}
