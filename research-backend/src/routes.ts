import { Hono, type Context } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import type { JobRow, JobStorage, JobStorageLike } from "./storage/port";
import { buildDcfResponse } from "./dcf";
import { computeComposite } from "./dcf/engine";
import { extractAssumptionsWithProvenance, coerceAssumptions } from "./dcf/extract";
import { assembleDcfReport } from "./dcf/report";
import { generateDeck, type Deck } from "./pitch";
import { analyzeReviews, parseReviewAnalyzerRequest } from "./review-analyzer";
import type { LlmProvider, SearchOpts, SearchProvider } from "./providers/types";
import { buildFreshData, buildUnavailableFreshData, type FreshData } from "./fresh-data";
import {
  IdempotencyConflictError,
  type EnqueueOutcome,
  type QueueEntry,
} from "./queue/port";
import { getTask } from "./tasks/registry";
import { FINANCE_ARTIFACT_SECTION, financeSkillForTask, parseFinanceArtifact } from "./tasks/finance-lab-v2";
import { ENGINE_VERSION } from "./finance-lab-v2/engine";
import { isResearchSkillId, RESEARCH_METHODS } from "./finance-lab-v2/methods";
import { getResearchSample } from "./finance-lab-v2/samples";

const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:\-]{8,128}$/;
const JOB_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function publicQueue(entry: QueueEntry | undefined) {
  if (!entry) return null;
  return {
    state: entry.state,
    attempts: entry.attempts,
    maxAttempts: entry.maxAttempts,
    nextRunAt: entry.nextRunAt,
    cancelable: entry.state === "queued" || entry.state === "leased",
  };
}

function summary(j: JobRow, queue?: QueueEntry) {
  return {
    id: j.id,
    company: j.company,
    taskType: j.task_type,
    status: j.status,
    stage: j.stage,
    progress: j.progress,
    createdAt: j.created_at,
    queue: publicQueue(queue),
  };
}

class DeduplicatedSubmission extends Error {
  constructor(readonly jobId: string) {
    super("submission deduplicated");
  }
}

interface ActorScope {
  actorId: string | null;
  admin: boolean;
  financeSkill: string | null;
}

function actorScope(c: Context): ActorScope {
  const actorId = c.req.header("x-osborn-actor-id") ?? null;
  return { actorId, admin: actorId === null || c.req.header("x-osborn-actor-role") === "admin", financeSkill: c.req.header("x-osborn-finance-skill") ?? null };
}

function canRead(job: JobRow, scope: ActorScope): boolean {
  if (financeSkillForTask(job.task_type)) return job.owner_id !== null && job.owner_id === scope.actorId && scope.financeSkill === financeSkillForTask(job.task_type);
  return scope.admin || (job.owner_id !== null && job.owner_id === scope.actorId);
}

function canCancel(job: JobRow, scope: ActorScope): boolean {
  if (financeSkillForTask(job.task_type)) return job.owner_id !== null && job.owner_id === scope.actorId && scope.financeSkill === financeSkillForTask(job.task_type);
  return scope.admin || (job.owner_id !== null && job.owner_id === scope.actorId);
}

async function persistFreshData(db: JobStorageLike, data: FreshData, ownerId: string | null) {
  const saved = await db.saveFreshDataRun({
    owner_id: ownerId,
    entity: data.entity,
    query: data.query,
    fields_json: JSON.stringify(data.fields),
    provider: data.provider,
    status: data.status,
    degradation_reason: data.degradationReason,
    facts_json: JSON.stringify(data.facts),
    attempted_at: data.attemptedAt,
    completed_at: data.completedAt,
  });
  return { ...data, provenanceId: saved.id };
}

function deriveTitle(taskType: string, input: Record<string, unknown>): string {
  const financeSkill = financeSkillForTask(taskType);
  if (financeSkill) return `${RESEARCH_METHODS[financeSkill].title} · ${String((input.packet as { entity: string }).entity)}`;
  if (taskType === "diligence") return String(input.company);
  if (taskType === "investor-tracking") return `投资人动向 · ${(input.names as string[]).length} 个对象`;
  if (taskType === "ma-scan") return `并购追踪 · ${input.keyword}`;
  if (taskType === "pe-portfolio") return `PE 组合 · ${input.fund}`;
  return taskType;
}

export function createApp(opts: {
  db: JobStorageLike;
  /** SQLite fallback; PostgreSQL supplies submit so job + queue share one server transaction. */
  enqueue?: (jobId: string, idempotencyKey?: string) => EnqueueOutcome | void;
  submit?: (input: {
    taskType: string;
    title: string;
    inputJson: string;
    ownerId: string | null;
    idempotencyKey?: string;
  }) => Promise<{ job: JobRow; deduplicated: boolean }>;
  cancel?: (jobId: string) => boolean | Promise<boolean>;
  queueStatus?: (jobId: string) => QueueEntry | undefined | Promise<QueueEntry | undefined>;
  apiKey: string;
  primary?: LlmProvider;
  search?: SearchProvider;
  /** RM-1 就绪探针。未注入视为就绪（createApp 本身在全同步 init 末端被调用）。 */
  ready?: () => boolean;
  /**
   * RM-2 / ADR-RM-003：SQLite 桥是否已超过 T+90 到期日。未注入视为 false。
   * 到期后 /ready 仍 200（到期不得人为制造停机），但 bridgeExpired:true
   * 供外部合成监控关键字断言 + 每日 scheduled proof 红灯。
   */
  bridgeExpired?: () => boolean;
}): Hono {
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true }));

  // RM-1: 就绪端点，无鉴权（同 /health）。index.ts 的 init 全同步且 serve() 最后 listen，
  // ready 标志在 serve() 之后同步置 true —— 任何请求可达时子系统必已全部初始化。
  app.get("/ready", (c) => {
    const ok = opts.ready ? opts.ready() : true;
    const bridgeExpired = opts.bridgeExpired ? opts.bridgeExpired() : false;
    return c.json({ ready: ok, bridgeExpired }, ok ? 200 : 503);
  });

  const guard = bearerAuth({ token: opts.apiKey });
  app.use("/jobs", guard);
  app.use("/jobs/*", guard);
  const actorGuard = async (c: Context, next: () => Promise<void>) => {
    const actorId = c.req.header("x-osborn-actor-id");
    const role = c.req.header("x-osborn-actor-role");
    if (actorId !== undefined && !/^[A-Za-z0-9._:@\-]{1,128}$/.test(actorId)) {
      return c.json({ code: "INVALID_ACTOR_CONTEXT", error: "调用身份上下文无效" }, 400);
    }
    if (actorId !== undefined && !["admin", "owner", "user"].includes(role ?? "")) {
      return c.json({ code: "INVALID_ACTOR_CONTEXT", error: "调用身份角色无效" }, 400);
    }
    await next();
  };
  app.use("/jobs", actorGuard);
  app.use("/jobs/*", actorGuard);
  app.use("/pitch", guard);
  app.use("/review-analyzer", guard);
  app.use("/dcf", guard);
  app.use("/dcf/*", guard);
  app.use("/search", guard);
  app.use("/fresh-data", guard);
  app.use("/dcf", actorGuard);
  app.use("/dcf/*", actorGuard);
  app.use("/fresh-data", actorGuard);
  app.use("/review-analyzer", actorGuard);
  app.use("/finance-lab/*", guard);
  app.use("/finance-lab/*", actorGuard);

  app.get("/finance-lab/catalog", (c) => {
    const skillId = c.req.query("skillId") ?? "";
    if (!isResearchSkillId(skillId)) return c.json({ code: "UNSUPPORTED_SKILL", error: "Select a registered finance research skill" }, 400);
    const scope = actorScope(c);
    if (!scope.actorId || scope.financeSkill !== skillId) return c.json({ code: "FINANCE_CONTEXT_REQUIRED", error: "Use the authorized finance research workspace" }, 403);
    return c.json({ skillId, taskType: `finance-lab:${skillId}`, version: ENGINE_VERSION, ...getResearchSample(skillId), method: RESEARCH_METHODS[skillId], verificationStatus: "requires-cloud-and-semantic-benchmark", formats: ["JSON", "HTML"] });
  });

  // 最新数据端点（generic-dcf §C task 3）：用权威搜索整理带引用的 facts，供前端/模型注入使用。
  // 未配置或调用失败时仍返回 200，但必须明确标记 degraded 并持久化来源尝试。
  app.post("/fresh-data", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { entity?: unknown; fields?: unknown };
    const request = {
      entity: typeof body.entity === "string" ? body.entity.trim() : "",
      fields: Array.isArray(body.fields) ? body.fields.map(String) : [],
    };
    if (!request.entity) return c.json({ code: "INVALID_ENTITY", error: "请提供实体 entity" }, 400);
    const fd = opts.search
      ? await buildFreshData(opts.search, request)
      : buildUnavailableFreshData(request);
    try {
      return c.json(await persistFreshData(opts.db, fd, actorScope(c).actorId));
    } catch {
      return c.json({ code: "PROVENANCE_PERSIST_FAILED", error: "最新资料证据无法保存，请稍后重试" }, 503);
    }
  });

  // 通用搜索端点（generic-dcf §C task 6）：直接透传 router 搜索结果，供前端 /api/search 代理调用。
  // 未配置 search 或搜索抛错时非致命，返回空结果。
  app.post("/search", async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { query?: unknown; intent?: unknown };
    const intent =
      typeof b.intent === "string" && ["news", "authoritative", "context", "general"].includes(b.intent)
        ? (b.intent as SearchOpts["intent"])
        : undefined;
    const results = opts.search
      ? await opts.search.search(String(b.query ?? ""), { intent }).catch(() => [])
      : [];
    return c.json({ results });
  });

  app.post("/pitch", async (c) => {
    if (!opts.primary) return c.json({ error: "pitch 未配置" }, 503);
    const body = (await c.req.json().catch(() => null)) as
      | { material?: unknown; instruction?: unknown; currentDeck?: unknown }
      | null;
    const material = typeof body?.material === "string" ? body.material : "";
    const instruction = typeof body?.instruction === "string" ? body.instruction : undefined;
    const currentDeck = (body?.currentDeck ?? undefined) as Deck | undefined;
    if (!material.trim() && !(currentDeck && instruction)) {
      return c.json({ error: "请提供项目资料 material" }, 400);
    }
    try {
      const deck = await generateDeck(opts.primary, { material, instruction, currentDeck });
      return c.json(deck);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "生成失败" }, 502);
    }
  });

  app.post("/review-analyzer", async (c) => {
    if (!opts.primary) return c.json({ code: "REVIEW_ANALYZER_NOT_CONFIGURED", error: "评论分析未配置" }, 503);
    const body = await c.req.json().catch(() => null);
    const parsed = parseReviewAnalyzerRequest(body);
    if (!parsed.ok) return c.json({ code: "INVALID_REVIEW_INPUT", error: parsed.error }, 400);
    try {
      return c.json(await analyzeReviews(opts.primary, parsed.value));
    } catch {
      console.error(JSON.stringify({ event: "review_analyzer.failed" }));
      return c.json({ code: "REVIEW_ANALYSIS_FAILED", error: "评论分析失败，请稍后重试" }, 502);
    }
  });

  app.post("/dcf", async (c) => {
    if (!opts.primary) return c.json({ error: "dcf 未配置" }, 503);
    const body = (await c.req.json().catch(() => null)) as { company?: unknown } | null;
    const company = typeof body?.company === "string" ? body.company.trim() : "";
    if (!company) return c.json({ error: "请提供公司名 company" }, 400);
    try {
      const extraction = await extractAssumptionsWithProvenance(opts.primary, opts.search, company);
      const assumptions = extraction.assumptions;
      const result = computeComposite(assumptions);
      const html = assembleDcfReport(company, result, assumptions);
      let freshData;
      try {
        freshData = await persistFreshData(opts.db, extraction.freshData, actorScope(c).actorId);
      } catch {
        return c.json({ code: "PROVENANCE_PERSIST_FAILED", error: "最新资料证据无法保存，请稍后重试" }, 503);
      }
      return c.json({ ...buildDcfResponse(company, assumptions, result), freshData, html });
    } catch {
      return c.json({ code: "DCF_GENERATION_FAILED", error: "估值生成失败，请稍后重试" }, 502);
    }
  });

  // 确定性重算：用户在前端编辑假设后即时重算（无需 LLM，不依赖 primary）。
  app.post("/dcf/recompute", async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { company?: unknown; assumptions?: unknown }
      | null;
    const company = typeof body?.company === "string" && body.company.trim() ? body.company.trim() : "（自定义假设）";
    if (!body?.assumptions || typeof body.assumptions !== "object") {
      return c.json({ error: "请提供 assumptions 假设对象" }, 400);
    }
    try {
      const assumptions = coerceAssumptions(body.assumptions, company);
      const result = computeComposite(assumptions);
      const html = assembleDcfReport(company, result, assumptions);
      return c.json({ ...buildDcfResponse(company, assumptions, result), html });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : "重算失败" }, 502);
    }
  });

  app.post("/jobs", async (c) => {
    // RM-2 Task 4（checker P1）：SIGTERM 排水期间拒收新工作。server.close 只停新连接，
    // keep-alive 连接上的请求仍会到达 —— 写入口必须显式按就绪位拒绝，绝不入队后弃单。
    if (opts.ready && !opts.ready()) {
      return c.json({ error: "服务正在停机排水，暂不接受新任务，请稍后重试" }, 503);
    }
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const idempotencyKey = body?.idempotencyKey;
    if (idempotencyKey !== undefined && (typeof idempotencyKey !== "string" || !IDEMPOTENCY_KEY.test(idempotencyKey))) {
      return c.json({ code: "INVALID_IDEMPOTENCY_KEY", error: "idempotencyKey 必须为 8-128 位安全字符" }, 400);
    }
    // 兼容旧 {companyName, notes}
    let taskType: string;
    let rawInput: unknown;
    if (body && typeof body.companyName === "string") {
      taskType = "diligence";
      rawInput = { company: body.companyName, notes: body.notes };
    } else {
      taskType = typeof body?.taskType === "string" ? body.taskType : "";
      rawInput = body?.input;
    }
    const task = getTask(taskType);
    if (!task) return c.json({ error: `未知任务类型：${taskType || "(空)"}` }, 400);
    if (financeSkillForTask(taskType) && (!actorScope(c).actorId || actorScope(c).financeSkill !== financeSkillForTask(taskType))) return c.json({ code: "FINANCE_CONTEXT_REQUIRED", error: "Finance research requires an authenticated owner and exact skill context" }, 403);
    const v = task.validateInput(rawInput);
    if (!v.ok) return c.json({ error: v.error }, 400);
    const title = deriveTitle(taskType, v.value);
    // RM-3A（codex review round 2 的 P1）：业务行与队列行必须**同生共死**。
    // 旧顺序是先提交 jobs 行、再独立 enqueue —— 中间任何失败（SQLITE_BUSY、磁盘
    // 错误、入队冲突）都会留下一个既不可认领、也到不了终态的僵尸任务，而对账只在
    // 启动时跑，服务不重启它就一直卡着。放进同一个事务后这个口子在源头消失。
    try {
      const scope = actorScope(c);
      const inputJson = JSON.stringify(v.value);
      const queueKey = typeof idempotencyKey === "string"
        ? `${scope.actorId ?? "service"}:${idempotencyKey}`
        : undefined;
      if (opts.submit) {
        const submitted = await opts.submit({ taskType, title, inputJson, ownerId: scope.actorId, idempotencyKey: queueKey });
        return c.json(
          { jobId: submitted.job.id, deduplicated: submitted.deduplicated },
          submitted.deduplicated ? 200 : 201,
        );
      }
      if (!opts.enqueue) throw new Error("queue submission unavailable");
      const syncDb = opts.db as JobStorage;
      const job = syncDb.transaction(() => {
        const created = syncDb.createResearchJob(taskType, title, inputJson, scope.actorId);
        const outcome = opts.enqueue!(created.id, queueKey);
        if (outcome?.deduplicated && outcome.jobId !== created.id) {
          throw new DeduplicatedSubmission(outcome.jobId);
        }
        return created;
      });
      return c.json({ jobId: job.id, deduplicated: false }, 201);
    } catch (e) {
      if (e instanceof DeduplicatedSubmission) {
        return c.json({ jobId: e.jobId, deduplicated: true }, 200);
      }
      if (e instanceof IdempotencyConflictError) {
        return c.json(
          { code: "IDEMPOTENCY_CONFLICT", error: "该幂等键已用于不同任务载荷", jobId: e.existingJobId },
          409,
        );
      }
      // 入队失败 = 整笔回滚，没有任何行留下。诚实地报 502，让调用方重试。
      return c.json({ code: "QUEUE_SUBMISSION_FAILED", error: "任务入队失败，请重试" }, 502);
    }
  });

  app.get("/jobs", async (c) => {
    const taskType = c.req.query("taskType");
    const scope = actorScope(c);
    const ownerFilter = scope.admin ? undefined : scope.actorId ?? undefined;
    const jobs = await opts.db.listJobs(taskType, 50, ownerFilter);
    return c.json({ jobs: await Promise.all(jobs.filter(job => canRead(job, scope)).map(async (job) => summary(job, await opts.queueStatus?.(job.id)))) });
  });

  app.get("/jobs/:id/finance-artifact", async (c) => {
    const jobId = c.req.param("id");
    if (!JOB_ID.test(jobId)) return c.json({ code: "JOB_NOT_FOUND", error: "Research artifact not found" }, 404);
    const job = await opts.db.getJob(jobId);
    const skillId = job ? financeSkillForTask(job.task_type) : null;
    const requestedSkill = c.req.query("skillId");
    if (!job || !skillId || !canRead(job, actorScope(c)) || (requestedSkill && requestedSkill !== skillId)) return c.json({ code: "JOB_NOT_FOUND", error: "Research artifact not found" }, 404);
    if (job.status !== "done") return c.json({ code: "ARTIFACT_NOT_READY", status: job.status, error: "Research artifact is not complete" }, 409);
    try {
      const sections = await opts.db.listSections(job.id);
      const stored = sections.find(section => section.idx === 0 && section.title === FINANCE_ARTIFACT_SECTION);
      const artifact = parseFinanceArtifact(stored?.draft_md ?? null, job);
      const reportAvailable = !!(await opts.db.getReport(job.id));
      return c.json({ ...artifact, reportAvailable });
    } catch { return c.json({ code: "INVALID_ARTIFACT", error: "Retained research artifact failed provenance validation" }, 409); }
  });

  app.get("/jobs/:id", async (c) => {
    const jobId = c.req.param("id");
    if (!JOB_ID.test(jobId)) return c.json({ error: "任务不存在" }, 404);
    const job = await opts.db.getJob(jobId);
    if (!job || !canRead(job, actorScope(c))) return c.json({ error: "任务不存在" }, 404);
    return c.json({
      ...summary(job, await opts.queueStatus?.(job.id)),
      notes: job.notes,
      error: job.error,
      updatedAt: job.updated_at,
    });
  });

  app.post("/jobs/:id/cancel", async (c) => {
    const jobId = c.req.param("id");
    if (!JOB_ID.test(jobId)) {
      return c.json({ code: "JOB_NOT_FOUND", error: "任务不存在" }, 404);
    }
    const job = await opts.db.getJob(jobId);
    if (!job || !canCancel(job, actorScope(c))) {
      return c.json({ code: "JOB_NOT_FOUND", error: "任务不存在" }, 404);
    }
    if (!opts.cancel) return c.json({ code: "QUEUE_CONTROL_UNAVAILABLE", error: "任务控制暂不可用" }, 503);
    if (job.status === "done" || job.status === "failed" || job.status === "cancelled") {
      return c.json({ code: "JOB_NOT_CANCELABLE", error: "任务已处于终态，不能取消" }, 409);
    }
    try {
      if (!(await opts.cancel(jobId))) {
        return c.json({ code: "JOB_NOT_CANCELABLE", error: "任务已进入终态，不能取消" }, 409);
      }
      const cancelled = await opts.db.getJob(jobId);
      if (!cancelled) return c.json({ code: "JOB_NOT_FOUND", error: "任务不存在" }, 404);
      return c.json({ job: summary(cancelled, await opts.queueStatus?.(jobId)) });
    } catch {
      return c.json({ code: "QUEUE_CONTROL_UNAVAILABLE", error: "任务控制暂不可用" }, 503);
    }
  });

  app.get("/jobs/:id/report", async (c) => {
    const jobId = c.req.param("id");
    if (!JOB_ID.test(jobId)) return c.json({ error: "任务不存在" }, 404);
    const job = await opts.db.getJob(jobId);
    if (!job || !canRead(job, actorScope(c))) return c.json({ error: "任务不存在" }, 404);
    if (job.status !== "done") return c.json({ error: "报告尚未生成" }, 409);
    const html = await opts.db.getReport(job.id);
    if (!html) return c.json({ error: "报告缺失" }, 404);
    return c.html(html);
  });

  return app;
}
