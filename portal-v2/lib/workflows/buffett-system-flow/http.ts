/**
 * WP-2D：Buffett workflow HTTP 契约层（纯逻辑，无 server-only / Supabase 依赖）。
 *
 * 职责边界：
 *   * 特性开关 fail-closed（BUFFETT_WORKFLOW_ENABLED === 'true'）。
 *   * 公共 HTTP 契约解析：创建（architecture 5.3 扁平契约，服务端生成 runId）
 *     与转移（公共字符串 action 枚举 + 显式字段，确定性映射到内核动作 ——
 *     绝不做任何文本解释，prompt 类文本原样透传且永不参与控制流）。
 *   * 客户端永不提交：runId / userId / ownerId / 原始内核 action 对象 /
 *     owner 身份（override 操作者由已验证会话派生）。
 *   * 共享错误映射：AccessError 401/403、契约 400、服务 typed 404/409/422/503、
 *     未预期异常 500（一律脱敏 + 私有响应头）。
 *
 * 状态码划分：畸形请求/未知字段/非法枚举/非整数 revision = 400；
 * 内核 phase/gate/业务拒绝（经 BuffettServiceError INVALID_ACTION 等）= 422。
 */
import { AuditCheckSchema, type AuditCheck } from "@/lib/playground/types";
import {
  BREAKER_ORDER,
  BUFFETT_INPUT_SCHEMA_VERSION,
  BUFFETT_WORKFLOW_SKILL_ID,
  isIsoTimestamp,
  type BuffettAction,
} from "./definition";
import { isCanonicalUuid } from "./rpc-schema";
import {
  BuffettServiceError,
  validateIdempotencyKey,
} from "./service";
import type { BuffettServiceErrorCode } from "./service";

// ─── 开关 / 响应头 / envelope ─────────────────────────────────────────────────

export const BUFFETT_HTTP_SKILL_ID = BUFFETT_WORKFLOW_SKILL_ID;

/** 生产开关：仅字面量 'true' 放行；缺失/其它值一律 fail-closed。 */
export function buffettWorkflowEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.BUFFETT_WORKFLOW_ENABLED === "true";
}

export function buffettCorrelationId(request: Request): string {
  const candidate = request.headers.get("x-correlation-id");
  return candidate && /^[A-Za-z0-9._:\-]{8,128}$/.test(candidate)
    ? candidate
    : crypto.randomUUID();
}

export function buffettPrivateHeaders(id: string): HeadersInit {
  return { "cache-control": "private, no-store", "x-correlation-id": id };
}

function envelope(
  status: number,
  code: string,
  error: string,
  correlationId: string,
  retriable: boolean,
): Response {
  return Response.json(
    { code, error, correlationId, retriable },
    { status, headers: buffettPrivateHeaders(correlationId) },
  );
}

export function buffettWorkflowDisabledResponse(id: string): Response {
  return envelope(503, "BUFFETT_WORKFLOW_DISABLED", "Buffett workflow 功能尚未启用", id, false);
}

export function buffettRateLimitedResponse(id: string): Response {
  return envelope(429, "RATE_LIMITED", "Buffett workflow 请求过于频繁，请稍后再试", id, true);
}

export function buffettRateUnavailableResponse(id: string): Response {
  return envelope(503, "BUFFETT_RATE_LIMIT_UNAVAILABLE", "请求保护服务暂不可用", id, true);
}

/** retriable 语义：可重试 = 限流/存储/内部；确定性拒绝 = false。 */
const SERVICE_RETRIABLE: Partial<Record<BuffettServiceErrorCode, boolean>> = {
  STORE_UNAVAILABLE: true,
  STATE_INCONSISTENT: true,
};

export function buffettAccessDeniedResponse(status: 401 | 403, id: string): Response {
  return envelope(
    status,
    status === 401 ? "UNAUTHENTICATED" : "NOT_ENTITLED",
    "访问被拒绝",
    id,
    false,
  );
}

/**
 * 统一错误映射（含访问错误）。所有分支共用私有响应头与脱敏 message；
 * 未预期异常只返回固定 generic 文案，绝不透出内部细节。
 */
export function buffettErrorResponse(error: unknown, id: string): Response {
  if (error instanceof BuffettServiceError) {
    const retriable = SERVICE_RETRIABLE[error.code] ?? false;
    return Response.json(
      { code: error.code, error: error.message, correlationId: id, retriable },
      { status: error.httpStatus, headers: buffettPrivateHeaders(id) },
    );
  }
  if (error instanceof BuffettHttpError) {
    return envelope(error.status, error.code, error.message, id, false);
  }
  console.error(JSON.stringify({ event: "buffett.http.unexpected", correlationId: id }));
  return envelope(500, "BUFFETT_INTERNAL_ERROR", "Buffett workflow 服务内部错误", id, true);
}

// ─── 契约错误（HTTP 层 400） ──────────────────────────────────────────────────

export type BuffettHttpErrorCode = "INVALID_REQUEST" | "INVALID_IDEMPOTENCY_KEY" | "INVALID_RUN_ID";

export class BuffettHttpError extends Error {
  constructor(
    public readonly status: 400,
    public readonly code: BuffettHttpErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BuffettHttpError";
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(payload: Record<string, unknown>, field: string): string {
  const value = payload[field];
  if (typeof value !== "string") {
    throw new BuffettHttpError(400, "INVALID_REQUEST", `${field} 必须为字符串`);
  }
  return value;
}

function rejectUnknownKeys(payload: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): void {
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) {
      throw new BuffettHttpError(400, "INVALID_REQUEST", `${label} 含未知字段：${key}`);
    }
  }
}

/** 幂等键先于业务在 HTTP 层校验（复用 service 的同一规则，400 fail-closed）。 */
function checkIdempotencyKey(key: string): void {
  try {
    validateIdempotencyKey(key);
  } catch (error) {
    if (error instanceof BuffettServiceError) {
      throw new BuffettHttpError(400, "INVALID_IDEMPOTENCY_KEY", "idempotencyKey 必须为 8-128 位字母、数字或 . _ : -");
    }
    throw error;
  }
}

// ─── 创建契约（§5.3 扁平契约；runId 一律服务端生成） ────────────────────────

const CREATE_KEYS = new Set([
  "idempotencyKey",
  "inputSchemaVersion",
  "subject",
  "evidence",
  "researchObjective",
  "researchScope",
  "knownLimitations",
]);

export interface BuffettCreateRequest {
  idempotencyKey: string;
  inputSchemaVersion: string;
  subject: unknown;
  evidence: unknown;
  researchObjective: string;
  researchScope: string;
  knownLimitations: string[];
}

/**
 * 创建请求解析：未知字段拒绝（含 runId/userId/ownerId 注入）；inputSchemaVersion
 * 必须等于已验收版本；可选字段确定性默认（researchObjective/researchScope → ""，
 * knownLimitations → []）。subject/evidence 深层校验由 service 层（同一 400 面）执行。
 */
export function parseBuffettCreateRequest(body: unknown): BuffettCreateRequest {
  if (!isPlainRecord(body)) {
    throw new BuffettHttpError(400, "INVALID_REQUEST", "创建请求必须是 JSON 对象");
  }
  rejectUnknownKeys(body, CREATE_KEYS, "创建请求");
  for (const field of ["idempotencyKey", "inputSchemaVersion", "subject", "evidence"] as const) {
    if (!(field in body)) {
      throw new BuffettHttpError(400, "INVALID_REQUEST", `创建请求缺少必填字段：${field}`);
    }
  }
  const idempotencyKey = requireString(body, "idempotencyKey");
  checkIdempotencyKey(idempotencyKey);
  const inputSchemaVersion = requireString(body, "inputSchemaVersion");
  if (inputSchemaVersion !== BUFFETT_INPUT_SCHEMA_VERSION) {
    throw new BuffettHttpError(400, "INVALID_REQUEST", `inputSchemaVersion 必须为 ${BUFFETT_INPUT_SCHEMA_VERSION}`);
  }
  const researchObjective =
    body.researchObjective === undefined ? "" : requireString(body, "researchObjective");
  const researchScope = body.researchScope === undefined ? "" : requireString(body, "researchScope");
  let knownLimitations: string[] = [];
  if (body.knownLimitations !== undefined) {
    if (!Array.isArray(body.knownLimitations) || body.knownLimitations.some((v) => typeof v !== "string")) {
      throw new BuffettHttpError(400, "INVALID_REQUEST", "knownLimitations 必须为字符串数组");
    }
    knownLimitations = body.knownLimitations as string[];
  }
  return {
    idempotencyKey,
    inputSchemaVersion,
    subject: body.subject,
    evidence: body.evidence,
    researchObjective,
    researchScope,
    knownLimitations,
  };
}

// ─── 转移契约（公共 action 枚举 → 内核动作；无文本解释） ─────────────────────

export const BUFFETT_PUBLIC_ACTIONS = [
  "COMPLETE_IDENTITY",
  "PASS_G2",
  "SELECT_SKILLS",
  "CREATE_CHILD_RUN",
  "ATTACH_CHILD_RUN",
  "ENTER_P4",
  "RECORD_BREAKER",
  "RECORD_LIMITATION",
  "PASS_G3",
  "OVERRIDE_G3",
] as const;

export type BuffettPublicAction = (typeof BUFFETT_PUBLIC_ACTIONS)[number];

const BASE_TRANSITION_KEYS = new Set(["idempotencyKey", "expectedRevision", "action"]);

/** 每个公共动作的显式字段白名单（action/idempotencyKey/expectedRevision 之外）。 */
const ACTION_FIELD_SETS: Record<BuffettPublicAction, ReadonlySet<string>> = {
  COMPLETE_IDENTITY: new Set(),
  PASS_G2: new Set(),
  SELECT_SKILLS: new Set(["skillIds"]),
  CREATE_CHILD_RUN: new Set(["childRunId", "skillId", "mode"]),
  ATTACH_CHILD_RUN: new Set(["childRunId", "status", "checks", "terminalShare"]),
  ENTER_P4: new Set(),
  RECORD_BREAKER: new Set(["breakerId", "status", "note"]),
  RECORD_LIMITATION: new Set(["text"]),
  PASS_G3: new Set(),
  OVERRIDE_G3: new Set(["reason", "timestamp", "remainingRisks"]),
};

function validateChecksField(raw: unknown): AuditCheck[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    throw new BuffettHttpError(400, "INVALID_REQUEST", "checks 必须为数组");
  }
  return raw.map((item, index) => {
    const parsed = AuditCheckSchema.strict().safeParse(item);
    if (!parsed.success) {
      throw new BuffettHttpError(400, "INVALID_REQUEST", `checks[${index}] 结构非法`);
    }
    return parsed.data as AuditCheck;
  });
}

export interface BuffettTransitionRequest {
  idempotencyKey: string;
  expectedRevision: number;
  action: BuffettAction;
}

/**
 * 转移请求解析：公共枚举 + 显式字段 → 确定性映射到已验收内核动作。
 * 文本字段（reason/text/note…）只作为数据透传，永不解释；override 操作者由
 * 服务端会话派生注入，客户端不可提交 operator。
 */
export function parseBuffettTransitionRequest(
  body: unknown,
  ctx: { operatorId: string },
): BuffettTransitionRequest {
  if (!isPlainRecord(body)) {
    throw new BuffettHttpError(400, "INVALID_REQUEST", "转移请求必须是 JSON 对象");
  }
  if (typeof body.action !== "string" || !(body.action in ACTION_FIELD_SETS)) {
    throw new BuffettHttpError(400, "INVALID_REQUEST", "action 必须为已登记的公共动作枚举");
  }
  const publicAction = body.action as BuffettPublicAction;
  rejectUnknownKeys(body, new Set([...BASE_TRANSITION_KEYS, ...ACTION_FIELD_SETS[publicAction]]), "转移请求");
  for (const field of ["idempotencyKey", "expectedRevision", "action"] as const) {
    if (!(field in body)) {
      throw new BuffettHttpError(400, "INVALID_REQUEST", `转移请求缺少必填字段：${field}`);
    }
  }
  const idempotencyKey = requireString(body, "idempotencyKey");
  checkIdempotencyKey(idempotencyKey);
  const revision = body.expectedRevision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    throw new BuffettHttpError(400, "INVALID_REQUEST", "expectedRevision 必须为非负整数");
  }
  const action = mapPublicAction(publicAction, body, ctx);
  return { idempotencyKey, expectedRevision: revision, action };
}

function mapPublicAction(
  publicAction: BuffettPublicAction,
  body: Record<string, unknown>,
  ctx: { operatorId: string },
): BuffettAction {
  switch (publicAction) {
    case "COMPLETE_IDENTITY":
      return { type: "complete-identity" };
    case "PASS_G2":
      return { type: "evaluate-gate", gate: "G2" };
    case "PASS_G3":
      return { type: "evaluate-gate", gate: "G3" };
    case "ENTER_P4":
      return { type: "enter-p4" };
    case "SELECT_SKILLS": {
      const skillIds = body.skillIds;
      if (!Array.isArray(skillIds) || skillIds.some((v) => typeof v !== "string")) {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "skillIds 必须为字符串数组");
      }
      return { type: "select-skills", skillIds: skillIds as string[] };
    }
    case "CREATE_CHILD_RUN": {
      const childRunId = requireString(body, "childRunId");
      if (!isCanonicalUuid(childRunId)) {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "childRunId 必须为规范小写 UUID");
      }
      const mode = body.mode;
      if (mode !== "draft" && mode !== "sandbox" && mode !== "final") {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "mode 必须为 draft|sandbox|final");
      }
      return { type: "create-child-run", childRunId, skillId: requireString(body, "skillId"), mode };
    }
    case "ATTACH_CHILD_RUN": {
      const childRunId = requireString(body, "childRunId");
      if (!isCanonicalUuid(childRunId)) {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "childRunId 必须为规范小写 UUID");
      }
      const status = body.status;
      if (status !== "created" && status !== "running" && status !== "succeeded" && status !== "failed") {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "status 必须为 created|running|succeeded|failed");
      }
      const terminalShare = body.terminalShare;
      if (
        terminalShare !== undefined &&
        (typeof terminalShare !== "number" || !Number.isFinite(terminalShare) || terminalShare < 0 || terminalShare > 1)
      ) {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "terminalShare 必须为 [0,1] 内的有限数值");
      }
      return {
        type: "attach-child-run",
        childRunId,
        status,
        ...(body.checks !== undefined ? { checks: validateChecksField(body.checks) } : {}),
        ...(terminalShare !== undefined ? { terminalShare } : {}),
      };
    }
    case "RECORD_BREAKER": {
      const breakerId = requireString(body, "breakerId");
      if (!BREAKER_ORDER.includes(breakerId as never)) {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "breakerId 必须为 T1…T8");
      }
      const status = body.status;
      if (status !== "pass" && status !== "fail") {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "status 必须为 pass|fail");
      }
      return {
        type: "record-breaker",
        breakerId: breakerId as "T1" | "T2" | "T3" | "T4" | "T5" | "T6" | "T7" | "T8",
        status,
        ...(body.note !== undefined ? { note: requireString(body, "note") } : {}),
      };
    }
    case "RECORD_LIMITATION":
      return { type: "record-limitation", text: requireString(body, "text") };
    case "OVERRIDE_G3": {
      const timestamp = requireString(body, "timestamp");
      if (!isIsoTimestamp(timestamp)) {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "timestamp 必须为真实 ISO 8601 时间戳");
      }
      const remainingRisks = body.remainingRisks;
      if (!Array.isArray(remainingRisks) || remainingRisks.some((v) => typeof v !== "string")) {
        throw new BuffettHttpError(400, "INVALID_REQUEST", "remainingRisks 必须为字符串数组");
      }
      // operator 一律由已验证会话派生；reason 等文本仅作为数据透传（无解释）。
      return {
        type: "override-g3",
        operator: ctx.operatorId,
        timestamp,
        reason: requireString(body, "reason"),
        remainingRisks: remainingRisks as string[],
      };
    }
  }
}

// ─── 路径 runId ──────────────────────────────────────────────────────────────

/** 路径 runId 必须为规范小写 UUID；否则 400（fail-closed，不进入存储层）。 */
export function requireBuffettRunIdParam(runId: string): string {
  if (!isCanonicalUuid(runId)) {
    throw new BuffettHttpError(400, "INVALID_RUN_ID", "runId 必须为规范小写 UUID");
  }
  return runId;
}
