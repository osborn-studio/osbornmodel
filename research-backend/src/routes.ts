import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import type { Db, JobRow } from "./db";

function summary(j: JobRow) {
  return { id: j.id, company: j.company, status: j.status, stage: j.stage, progress: j.progress, createdAt: j.created_at };
}

export function createApp(opts: { db: Db; enqueue: (jobId: string) => void; apiKey: string }): Hono {
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true }));

  const guard = bearerAuth({ token: opts.apiKey });
  app.use("/jobs", guard);
  app.use("/jobs/*", guard);

  app.post("/jobs", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { companyName?: unknown; notes?: unknown } | null;
    const name = typeof body?.companyName === "string" ? body.companyName.trim() : "";
    if (!name || name.length > 100) return c.json({ error: "companyName 必填且不超过 100 字" }, 400);
    const notes = typeof body?.notes === "string" ? body.notes.slice(0, 2000) : undefined;
    const job = opts.db.createJob(name, notes);
    opts.enqueue(job.id);
    return c.json({ jobId: job.id }, 201);
  });

  app.get("/jobs", (c) => c.json({ jobs: opts.db.listJobs().map(summary) }));

  app.get("/jobs/:id", (c) => {
    const job = opts.db.getJob(c.req.param("id"));
    if (!job) return c.json({ error: "任务不存在" }, 404);
    return c.json({ ...summary(job), notes: job.notes, error: job.error, updatedAt: job.updated_at });
  });

  app.get("/jobs/:id/report", (c) => {
    const job = opts.db.getJob(c.req.param("id"));
    if (!job) return c.json({ error: "任务不存在" }, 404);
    if (job.status !== "done") return c.json({ error: "报告尚未生成" }, 409);
    const html = opts.db.getReport(job.id);
    if (!html) return c.json({ error: "报告缺失" }, 404);
    return c.html(html);
  });

  return app;
}
