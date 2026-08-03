// RM-2 Task 2（plan §6 Step 2）：存储端口（JobStorage port）。
// 这里只有类型与契约，不允许出现任何底层数据库驱动细节；
// SQLite 与 PostgreSQL 实现分别在 ./sqlite.ts 与 ./postgres.ts；业务代码一律面向本端口。
export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";

export interface JobRow {
  id: string;
  owner_id: string | null;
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

export type FreshDataRunStatus = "fresh" | "empty" | "degraded";

export interface FreshDataRunInput {
  owner_id: string | null;
  entity: string;
  query: string;
  fields_json: string;
  provider: string;
  status: FreshDataRunStatus;
  degradation_reason: "SEARCH_NOT_CONFIGURED" | "SEARCH_FAILED" | null;
  facts_json: string;
  attempted_at: string;
  completed_at: string;
}

export interface FreshDataRunRow extends FreshDataRunInput {
  id: string;
}

/** updateJob 允许修改的列集合（其余列不可经 patch 注入）。 */
export type JobPatch = Partial<Pick<JobRow, "status" | "stage" | "progress" | "error">>;

export interface JobStorage {
  createResearchJob(taskType: string, title: string, inputJson: string, ownerId?: string | null): JobRow;
  createJob(company: string, notes?: string): JobRow;
  getJob(id: string): JobRow | undefined;
  listJobs(taskType?: string, limit?: number, ownerId?: string): JobRow[];
  /**
   * RM-3A：所有尚未终结（queued / running）的任务，**不分页、不截断**。
   * 供启动期孤儿对账使用（queue/reconcile.ts）——用 listJobs 的默认 limit
   * 做这件事会静默漏掉超出 limit 的僵尸任务。
   */
  listUnfinishedJobs(): JobRow[];
  updateJob(id: string, patch: JobPatch): void;
  saveSection(section: SectionRow): void;
  listSections(jobId: string): SectionRow[];
  saveReport(jobId: string, html: string): void;
  getReport(jobId: string): string | undefined;
  saveFreshDataRun(run: FreshDataRunInput): FreshDataRunRow;
  listFreshDataRuns(entity?: string, limit?: number): FreshDataRunRow[];
  /**
   * RM-3A（codex review round 2 的 P1）：把若干次写合成一个原子单元。
   * 用途一：`POST /jobs` 的 jobs 行与 job_queue 行必须同生共死，否则中途失败会
   * 留下一个既不可认领也到不了终态的僵尸任务。
   * 用途二：queue/fenced-storage.ts 用它把"租约校验 + 业务写"锁进同一个事务。
   * 允许嵌套（实现内部退化为 savepoint）。
   */
  transaction<T>(fn: () => T): T;
  health(): { ok: true; backend: "sqlite" };
}

/**
 * RM-3B PostgreSQL implementation. The SQLite bridge remains synchronous so its
 * contract tests keep exercising the exact RM-3A semantics; hosted PostgreSQL is
 * necessarily asynchronous. Runtime code consumes JobStorageLike and awaits both.
 */
export interface AsyncJobStorage {
  createResearchJob(taskType: string, title: string, inputJson: string, ownerId?: string | null): Promise<JobRow>;
  createJob(company: string, notes?: string): Promise<JobRow>;
  getJob(id: string): Promise<JobRow | undefined>;
  listJobs(taskType?: string, limit?: number, ownerId?: string): Promise<JobRow[]>;
  listUnfinishedJobs(): Promise<JobRow[]>;
  updateJob(id: string, patch: JobPatch): Promise<void>;
  saveSection(section: SectionRow): Promise<void>;
  listSections(jobId: string): Promise<SectionRow[]>;
  saveReport(jobId: string, html: string): Promise<void>;
  getReport(jobId: string): Promise<string | undefined>;
  saveFreshDataRun(run: FreshDataRunInput): Promise<FreshDataRunRow>;
  listFreshDataRuns(entity?: string, limit?: number): Promise<FreshDataRunRow[]>;
  health(): Promise<{ ok: true; backend: "postgres" }>;
}

export type JobStorageLike = JobStorage | AsyncJobStorage;
