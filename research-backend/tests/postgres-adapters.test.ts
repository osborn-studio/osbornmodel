import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PostgresResearchBackend } from "../src/postgres/backend";
import { LeaseLostError } from "../src/queue/fenced-storage";
import { buildFixtureDocs, loadFrozenParity, PARITY_QUERIES } from "./fixtures/corpus-fixture";

const livePasswordPath = process.env.RM3_POSTGRES_TEST_PASSWORD_PATH;
const livePassword = livePasswordPath ? readFileSync(livePasswordPath, "utf8").trim() : "";
if (livePasswordPath && !livePassword) throw new Error("RM3 PostgreSQL test password file is empty");
const connectionString = process.env.RM3_POSTGRES_TEST_URL ?? (livePassword
  ? `postgresql://osbornmodel_runtime.xwawomhbenqjexuqiniv:${encodeURIComponent(livePassword)}@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`
  : undefined);
const suite = connectionString ? describe : describe.skip;

suite("RM-3B PostgreSQL adapters", () => {
  let backend: PostgresResearchBackend;

  beforeAll(async () => {
    backend = new PostgresResearchBackend({
      connectionString: connectionString!,
      ca: process.env.RM3_POSTGRES_TEST_CA_PATH
        ? readFileSync(process.env.RM3_POSTGRES_TEST_CA_PATH, "utf8")
        : undefined,
      applicationName: "osbornmodel-rm3b-tests",
      backoffBaseMs: 5,
      backoffMaxMs: 20,
      maxLeaseMs: 60_000,
    });
    if (process.env.RM3_POSTGRES_SCHEMA_READY !== "1") {
      const migration = readFileSync(resolve("migrations/postgres/0001_research_schema.sql"), "utf8");
      await backend.pool.query(migration);
    }
  }, 60_000);

  beforeEach(async () => {
    await backend.pool.query(
      "DELETE FROM research.job_queue; DELETE FROM research.sections; DELETE FROM research.reports; DELETE FROM research.fresh_data_runs; DELETE FROM research.corpus_docs; DELETE FROM research.jobs;",
    );
  }, 30_000);

  afterAll(async () => {
    if (!backend) return;
    try {
      await backend.pool.query(
        "DELETE FROM research.job_queue; DELETE FROM research.sections; DELETE FROM research.reports; DELETE FROM research.fresh_data_runs; DELETE FROM research.corpus_docs; DELETE FROM research.jobs;",
      );
    } finally {
      await backend.close();
    }
  });

  it("persists jobs, sections, reports and provenance", async () => {
    const job = await backend.storage.createResearchJob("diligence", "宁德时代", '{"company":"宁德时代"}', "actor-a");
    await backend.storage.updateJob(job.id, { status: "running", stage: "research", progress: 1 });
    await backend.storage.saveSection({
      job_id: job.id,
      idx: 0,
      title: "概览",
      draft_md: "draft",
      verify_status: "verified",
      verify_notes: null,
      citations_json: "[]",
    });
    await backend.storage.saveReport(job.id, "<html>ok</html>");
    const provenance = await backend.storage.saveFreshDataRun({
      owner_id: "actor-a",
      entity: "宁德时代",
      query: "宁德时代 年报",
      fields_json: "[]",
      provider: "test",
      status: "fresh",
      degradation_reason: null,
      facts_json: "[]",
      attempted_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    });
    expect(await backend.storage.getJob(job.id)).toMatchObject({ status: "running", stage: "research", progress: 1 });
    expect(await backend.storage.listSections(job.id)).toHaveLength(1);
    expect(await backend.storage.getReport(job.id)).toBe("<html>ok</html>");
    expect((await backend.storage.listFreshDataRuns("宁德时代"))[0]?.id).toBe(provenance.id);
  }, 60_000);

  it("atomically deduplicates submission and fences business writes", async () => {
    const input = {
      taskType: "diligence",
      title: "A",
      inputJson: '{"company":"A"}',
      ownerId: "actor-a",
      idempotencyKey: "actor-a:rm3b-idempotency",
    };
    const first = await backend.submit(input);
    const replay = await backend.submit(input);
    expect(first.deduplicated).toBe(false);
    expect(replay).toMatchObject({ deduplicated: true, job: { id: first.job.id } });
    expect(await backend.storage.listJobs()).toHaveLength(1);

    const lease = await backend.queue.claim("worker-a", 10_000);
    expect(lease?.jobId).toBe(first.job.id);
    const fenced = backend.fencedStorage(lease!.leaseId);
    await fenced.updateJob(first.job.id, { status: "running" });
    expect(await backend.queue.cancel(first.job.id)).toBe(true);
    await expect(fenced.updateJob(first.job.id, { status: "done" })).rejects.toBeInstanceOf(LeaseLostError);
  }, 60_000);

  it("two concurrent workers claim an exact partition without duplicates", async () => {
    const ids = Array.from({ length: 24 }, () => randomUUID());
    const now = new Date().toISOString();
    const queueNow = Date.now();
    await backend.pool.query(
      `INSERT INTO research.jobs
       (id,owner_id,company,notes,task_type,input_json,status,stage,progress,error,created_at,updated_at)
       SELECT id,NULL,'concurrency-' || ord::text,NULL,'diligence','{}','queued',NULL,0,NULL,$2,$2
       FROM unnest($1::uuid[]) WITH ORDINALITY AS seeded(id,ord)`,
      [ids, now],
    );
    await backend.pool.query(
      `INSERT INTO research.job_queue
       (job_id,payload,idempotency_key,state,attempts,max_attempts,next_run_at,lease_id,owner,leased_until,last_error,created_at,updated_at)
       SELECT id,'{}',NULL,'queued',0,3,$2,NULL,NULL,NULL,NULL,$2,$2 FROM unnest($1::uuid[]) AS seeded(id)`,
      [ids, queueNow],
    );
    const drain = async (owner: string) => {
      const ids: string[] = [];
      while (true) {
        const lease = await backend.queue.claim(owner, 30_000);
        if (!lease) break;
        ids.push(lease.jobId);
        expect(await backend.queue.complete(lease.leaseId)).toBe("committed");
      }
      return ids;
    };
    const [left, right] = await Promise.all([drain("worker-left"), drain("worker-right")]);
    expect(left.length + right.length).toBe(24);
    expect(new Set([...left, ...right]).size).toBe(24);
  }, 120_000);

  it("preserves lease, heartbeat, retry, dead-letter and cancel semantics", async () => {
    const retryJob = await backend.storage.createResearchJob("diligence", "retry", "{}" );
    await backend.queue.enqueue({ jobId: retryJob.id, payload: "{}", maxAttempts: 2 });
    const first = await backend.queue.claim("worker", 10_000);
    expect(await backend.queue.heartbeat(first!.leaseId, 10_000)).toBe(true);
    expect((await backend.queue.fail(first!.leaseId, "first")).outcome).toBe("retry");
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 10));
    const second = await backend.queue.claim("worker", 10_000);
    expect((await backend.queue.fail(second!.leaseId, "second")).outcome).toBe("dead-letter");
    expect((await backend.queue.get(retryJob.id))?.state).toBe("dead");

    const cancelJob = await backend.storage.createResearchJob("diligence", "cancel", "{}");
    await backend.queue.enqueue({ jobId: cancelJob.id, payload: "{}" });
    expect(await backend.queue.cancel(cancelJob.id)).toBe(true);
    expect((await backend.queue.get(cancelJob.id))?.state).toBe("cancelled");
  }, 60_000);

  it("takes over expired leases and reconnects after a forced client disconnect", async () => {
    const job = await backend.storage.createResearchJob("diligence", "expiry", "{}");
    await backend.queue.enqueue({ jobId: job.id, payload: "{}" });
    const stale = await backend.queue.claim("worker-stale", 1_000);
    expect(stale).toBeDefined();
    const deadline = Date.now() + 5_000;
    let takeover;
    do {
      await new Promise((resolveSleep) => setTimeout(resolveSleep, 100));
      takeover = await backend.queue.claim("worker-takeover", 10_000);
    } while (!takeover && Date.now() < deadline);
    expect(takeover?.jobId).toBe(job.id);
    expect(await backend.queue.heartbeat(stale!.leaseId, 10_000)).toBe(false);
    expect(await backend.queue.complete(stale!.leaseId)).toBe("stale-lease");
    expect(await backend.queue.complete(takeover!.leaseId)).toBe("committed");

    const client = await backend.pool.connect();
    expect((await client.query<{ ok: number }>("SELECT 1 AS ok")).rows[0]?.ok).toBe(1);
    client.release(new Error("RM-3B forced connection interruption"));
    const replacement = await backend.pool.connect();
    try {
      expect(replacement).not.toBe(client);
      expect((await replacement.query<{ ok: number }>("SELECT 1 AS ok")).rows[0]?.ok).toBe(1);
    } finally {
      replacement.release();
    }
  }, 60_000);

  it("dead-letters an expired final-attempt lease during the next claim without requiring a restart", async () => {
    const job = await backend.storage.createResearchJob("diligence", "expired-final-attempt", "{}");
    await backend.queue.enqueue({ jobId: job.id, payload: "{}", maxAttempts: 1 });
    expect(await backend.queue.claim("crashed-worker", 1_000)).toBeDefined();
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 2_000));

    expect(await backend.queue.claim("healthy-worker", 10_000)).toBeUndefined();
    expect(await backend.queue.get(job.id)).toMatchObject({
      state: "dead",
      lastError: "租约过期且已达投递上限",
    });
  }, 60_000);

  it("matches the frozen 17-query corpus and covers 321-doc CJK/mixed probes", async () => {
    const docs = buildFixtureDocs();
    expect(await backend.corpus.ingest(docs, "rm3b-parity")).toBe(200);
    const frozen = loadFrozenParity();
    for (const query of PARITY_QUERIES) {
      const actual = await backend.corpus.search(query.query, query.maxResults);
      const expected = frozen.queries.find((row) => row.query === query.query)!;
      expect(actual.map((row) => row.url), query.query).toEqual(expected.results.map((row) => row.url));
    }

    const supplements = Array.from({ length: 121 }, (_, index) => ({
      title: `供应链研究 ${index}`,
      url: `https://rm3b.invalid/supplement-${index}`,
      snippet: index === 0 ? "动力电池 supply-chain 2026，CATL/宁德时代。" : `混合语言 research note ${index}`,
      sourceType: "web" as const,
    }));
    expect(await backend.corpus.ingest(supplements, "rm3b-supplement")).toBe(121);
    expect(await backend.corpus.count()).toBe(321);
    expect((await backend.corpus.search("电池", 5)).length).toBeGreaterThan(0);
    expect((await backend.corpus.search("supply-chain 宁德时代", 5))[0]?.url).toBe(supplements[0]!.url);
    expect(await backend.corpus.search("A B", 5)).toEqual([]);
  }, 120_000);
});
