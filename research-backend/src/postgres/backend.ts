import type { Pool, PoolClient } from "pg";
import { createResearchPool, isPgUniqueViolation, withPgTransaction } from "./client";
import { PostgresJobStorage } from "../storage/postgres";
import type {
  AsyncJobStorage,
  FreshDataRunInput,
  JobPatch,
  JobRow,
  SectionRow,
} from "../storage/port";
import { PostgresQueue, type PostgresQueueOptions } from "../queue/postgres-queue";
import { IdempotencyConflictError } from "../queue/port";
import { LeaseLostError } from "../queue/fenced-storage";
import { PostgresCorpusSearch } from "../providers/search/postgres-corpus";
import { asIso } from "./client";

interface SubmitInput {
  taskType: string;
  title: string;
  inputJson: string;
  ownerId: string | null;
  idempotencyKey?: string;
}

export interface SubmitResult {
  job: JobRow;
  deduplicated: boolean;
}

export interface PostgresResearchBackendOptions extends PostgresQueueOptions {
  connectionString: string;
  poolMax?: number;
  applicationName?: string;
  ca?: string;
}

interface ExistingSubmissionRow {
  job_id: string;
  payload: string;
}

interface RawJobRow extends Omit<JobRow, "created_at" | "updated_at"> {
  created_at: string | Date;
  updated_at: string | Date;
}

const mapJob = (row: RawJobRow): JobRow => ({
  ...row,
  created_at: asIso(row.created_at),
  updated_at: asIso(row.updated_at),
});

export class PostgresResearchBackend {
  readonly pool: Pool;
  readonly storage: PostgresJobStorage;
  readonly queue: PostgresQueue;
  readonly corpus: PostgresCorpusSearch;

  constructor(opts: PostgresResearchBackendOptions) {
    this.pool = createResearchPool({
      connectionString: opts.connectionString,
      max: opts.poolMax,
      applicationName: opts.applicationName,
      ca: opts.ca,
    });
    this.storage = new PostgresJobStorage(this.pool);
    this.queue = new PostgresQueue(this.pool, opts);
    this.corpus = new PostgresCorpusSearch(this.pool);
  }

  async health(): Promise<void> {
    await Promise.all([this.storage.health(), this.corpus.health(), this.queue.stats()]);
  }

  private async existingSubmission(db: Pool | PoolClient, key: string): Promise<ExistingSubmissionRow | undefined> {
    const result = await db.query<ExistingSubmissionRow>(
      "SELECT job_id::text,payload FROM research.job_queue WHERE idempotency_key=$1",
      [key],
    );
    return result.rows[0];
  }

  private async jobUsing(db: Pool | PoolClient, id: string): Promise<JobRow | undefined> {
    const result = await db.query<RawJobRow>("SELECT * FROM research.jobs WHERE id=$1", [id]);
    return result.rows[0] ? mapJob(result.rows[0]) : undefined;
  }

  private async deduplicatedResult(db: Pool | PoolClient, input: SubmitInput): Promise<SubmitResult | undefined> {
    if (!input.idempotencyKey) return undefined;
    const existing = await this.existingSubmission(db, input.idempotencyKey);
    if (!existing) return undefined;
    if (existing.payload !== input.inputJson) {
      throw new IdempotencyConflictError(input.idempotencyKey, existing.job_id, "载荷与既有任务不同");
    }
    const job = await this.jobUsing(db, existing.job_id);
    if (!job) throw new Error(`queue/job integrity violation for ${existing.job_id}`);
    return { job, deduplicated: true };
  }

  async submit(input: SubmitInput): Promise<SubmitResult> {
    try {
      return await withPgTransaction(this.pool, async (client) => {
        const duplicate = await this.deduplicatedResult(client, input);
        if (duplicate) return duplicate;
        const storage = new PostgresJobStorage(client);
        const job = await storage.createResearchJob(input.taskType, input.title, input.inputJson, input.ownerId);
        await this.queue.enqueueUsing(client, {
          jobId: job.id,
          payload: input.inputJson,
          idempotencyKey: input.idempotencyKey,
        });
        return { job, deduplicated: false };
      });
    } catch (error) {
      if (!isPgUniqueViolation(error)) throw error;
      const duplicate = await this.deduplicatedResult(this.pool, input);
      if (duplicate) return duplicate;
      throw error;
    }
  }

  async cancel(jobId: string): Promise<boolean> {
    return withPgTransaction(this.pool, async (client) => {
      const cancelled = await this.queue.cancelUsing(client, jobId);
      if (cancelled) {
        await new PostgresJobStorage(client).updateJob(jobId, {
          status: "cancelled",
          stage: null,
          error: null,
        });
      }
      return cancelled;
    });
  }

  async reconcileOrphans(maxAdopt: number): Promise<{ adopted: string[]; skipped: number }> {
    return withPgTransaction(this.pool, async (client) => {
      const storage = new PostgresJobStorage(client);
      const out = { adopted: [] as string[], skipped: 0 };
      for (const job of await storage.listUnfinishedJobs()) {
        if (await this.queue.getUsing(client, job.id, true)) continue;
        if (out.adopted.length >= Math.max(1, maxAdopt)) {
          out.skipped += 1;
          continue;
        }
        await this.queue.enqueueUsing(client, { jobId: job.id, payload: job.input_json ?? "{}" });
        if (job.status === "running") {
          await storage.updateJob(job.id, { status: "queued", stage: null, error: null });
        }
        out.adopted.push(job.id);
      }
      return out;
    });
  }

  fencedStorage(leaseId: string): AsyncJobStorage {
    const read = this.storage;
    const fencedWrite = async <T>(fn: (storage: PostgresJobStorage) => Promise<T>): Promise<T> =>
      withPgTransaction(this.pool, async (client) => {
        if (!(await this.queue.holdsLeaseUsing(client, leaseId, true))) throw new LeaseLostError(leaseId);
        return fn(new PostgresJobStorage(client));
      });

    return {
      createResearchJob: (taskType, title, inputJson, ownerId) =>
        fencedWrite((storage) => storage.createResearchJob(taskType, title, inputJson, ownerId)),
      createJob: (company, notes) => fencedWrite((storage) => storage.createJob(company, notes)),
      updateJob: (id: string, patch: JobPatch) => fencedWrite((storage) => storage.updateJob(id, patch)),
      saveSection: (section: SectionRow) => fencedWrite((storage) => storage.saveSection(section)),
      saveReport: (jobId: string, html: string) => fencedWrite((storage) => storage.saveReport(jobId, html)),
      saveFreshDataRun: (run: FreshDataRunInput) => fencedWrite((storage) => storage.saveFreshDataRun(run)),
      getJob: (id: string) => read.getJob(id),
      listJobs: (taskType?: string, limit?: number, ownerId?: string) => read.listJobs(taskType, limit, ownerId),
      listUnfinishedJobs: () => read.listUnfinishedJobs(),
      listSections: (jobId: string) => read.listSections(jobId),
      getReport: (jobId: string) => read.getReport(jobId),
      listFreshDataRuns: (entity?: string, limit?: number) => read.listFreshDataRuns(entity, limit),
      health: () => read.health(),
    };
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
