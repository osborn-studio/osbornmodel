/**
 * WP-2F：Buffett workflow playground —— 客户端公共契约（纯数据/纯函数）。
 *
 * 边界约束（与 WP-2D HTTP 契约层一一对应）：
 *   * 只使用公共 action 字符串与扁平请求字段；永不提交 runId/owner/user/
 *     operator 或原始内核 action 对象（operator 由服务端会话派生）。
 *   * 不 import 任何 workflow 内核（reducer/gates/service/persistence）、
 *     engine registry、supabase 或 server-only 模块；本文件可在浏览器运行。
 *   * 证据/说明类文本只作为惰性数据透传，永不参与 skill/gate/route 选择。
 *
 * 服务端状态视图类型在本文件本地声明（结构上与内核 BuffettRunState 一致，
 * 由 tests/playground/buffett-system-flow-*.test.ts 的兼容性断言守护），
 * 避免客户端模块图引入 lib/workflows/**。
 */
import type {
  AuditCheck,
  Blocker,
  EvidenceRecord,
  GateResult,
  VersionTuple,
  WorkflowPhase,
} from "@/lib/playground/types";

// ─── 公共 action 字符串（与 http.ts BUFFETT_PUBLIC_ACTIONS 逐字一致） ─────────

export const BUFFETT_UI_PUBLIC_ACTIONS = [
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

export type BuffettUiPublicAction = (typeof BUFFETT_UI_PUBLIC_ACTIONS)[number];

export const BUFFETT_UI_INPUT_SCHEMA_VERSION = "1.0.0";

// ─── Breaker 固定展示顺序（与内核 BREAKER_ORDER 完全一致：T4,T1,T2,T3,T5,T6,T7,T8）

export const BREAKER_UI_ORDER = [
  "T4",
  "T1",
  "T2",
  "T3",
  "T5",
  "T6",
  "T7",
  "T8",
] as const;

export type BreakerUiId = (typeof BREAKER_UI_ORDER)[number];

/** 展示层标签映射（与内核 BREAKER_LABELS 一致；由测试守护逐字相等）。 */
export const BREAKER_UI_LABELS: Readonly<Record<BreakerUiId, string>> = {
  T1: "circle-of-competence",
  T2: "durable-moat",
  T3: "management-integrity",
  T4: "terminal-share-concentration",
  T5: "margin-of-safety",
  T6: "earnings-power-stability",
  T7: "capital-allocation",
  T8: "price-discipline",
};

/** 唯一可移交的下游估值 skill（由服务端页面经 registry 派生后作为 props 注入）。 */
export interface DownstreamSkillLink {
  skillId: string;
  label: string;
  href: string;
}

// ─── 服务端状态视图（只读镜像；全部字段来自服务端响应，客户端不改写） ─────────

export type ChildRunModeUi = "draft" | "sandbox" | "final";
export type ChildRunStatusUi = "created" | "running" | "succeeded" | "failed";
export type ReportStatusUi = "pending" | "blocked" | "conditional" | "ready";

export interface ChildRunRecordUi {
  childRunId: string;
  skillId: string;
  mode: ChildRunModeUi;
  status: ChildRunStatusUi;
  checks: AuditCheck[];
  terminalShare?: number;
}

export interface BreakerRecordUi {
  breakerId: BreakerUiId;
  status: "pass" | "fail";
  note?: string;
}

export interface OverrideRecordUi {
  operator: string;
  timestamp: string;
  reason: string;
  remainingRisks: string[];
}

export interface SubjectIdentityUi {
  entityId: string;
  entityName: string;
  valuationDate: string;
  currency: string;
  unit?: string;
}

export interface BuffettRunView {
  resultKind: "workflow-state";
  runId: string;
  revision: number;
  version: VersionTuple;
  phase: WorkflowPhase;
  inputSchemaVersion: string;
  subject: SubjectIdentityUi | null;
  subjectComplete: boolean;
  researchObjective: string;
  researchScope: string;
  knownLimitations: string[];
  gates: GateResult[];
  evidence: EvidenceRecord[];
  recommendedSkillIds: string[];
  selectedSkillIds: string[];
  childRuns: ChildRunRecordUi[];
  childRunIds: string[];
  breakers: BreakerRecordUi[];
  limitations: string[];
  overrides: OverrideRecordUi[];
  reportStatus: ReportStatusUi;
  blockers: Blocker[];
  transitions: TransitionAuditUi[];
}

/** 服务端转移审计记录的只读展示视图（仅计数/类型/阶段，含幂等键以外的元数据）。 */
export interface TransitionAuditUi {
  sequence: number;
  revision: number;
  actionType: string;
  fromPhase: string;
  toPhase: string;
}

// ─── 请求体构造（纯函数；扁平公共契约，无任何身份/内部字段） ─────────────────

export interface CreateRunPayloadInput {
  idempotencyKey: string;
  subject: SubjectIdentityUi;
  evidence: EvidenceRecord[];
  researchObjective: string;
  researchScope: string;
  knownLimitations: string[];
}

/** 创建载荷：只含 CREATE_KEYS 白名单字段；runId 一律服务端生成。 */
export function buildCreateRunPayload(input: CreateRunPayloadInput): Record<string, unknown> {
  return {
    idempotencyKey: input.idempotencyKey,
    inputSchemaVersion: BUFFETT_UI_INPUT_SCHEMA_VERSION,
    subject: input.subject,
    evidence: input.evidence,
    researchObjective: input.researchObjective,
    researchScope: input.researchScope,
    knownLimitations: input.knownLimitations,
  };
}

export interface TransitionPayloadInput {
  idempotencyKey: string;
  expectedRevision: number;
  action: BuffettUiPublicAction;
  fields?: Record<string, unknown>;
}

/**
 * 转移载荷：基座字段 + 各 action 显式字段白名单（与 http.ts ACTION_FIELD_SETS
 * 一致）。构造器只接受白名单内的字段键，防御性过滤任何 runId/operator 之类
 * 的注入键 —— 即使上游 UI 出错，也不会把它们送上网络。
 */
const ACTION_UI_FIELD_SETS: Record<BuffettUiPublicAction, readonly string[]> = {
  COMPLETE_IDENTITY: [],
  PASS_G2: [],
  SELECT_SKILLS: ["skillIds"],
  CREATE_CHILD_RUN: ["childRunId", "skillId", "mode"],
  ATTACH_CHILD_RUN: ["childRunId", "status", "checks", "terminalShare"],
  ENTER_P4: [],
  RECORD_BREAKER: ["breakerId", "status", "note"],
  RECORD_LIMITATION: ["text"],
  PASS_G3: [],
  OVERRIDE_G3: ["reason", "timestamp", "remainingRisks"],
};

const FORBIDDEN_TRANSITION_KEYS = new Set([
  "runId",
  "userId",
  "ownerId",
  "owner",
  "user",
  "operator",
  "operatorId",
]);

export function buildTransitionPayload(input: TransitionPayloadInput): Record<string, unknown> {
  const allowed = ACTION_UI_FIELD_SETS[input.action];
  const payload: Record<string, unknown> = {
    idempotencyKey: input.idempotencyKey,
    expectedRevision: input.expectedRevision,
    action: input.action,
  };
  for (const [key, value] of Object.entries(input.fields ?? {})) {
    if (FORBIDDEN_TRANSITION_KEYS.has(key) || !allowed.includes(key)) continue;
    if (value === undefined) continue;
    payload[key] = value;
  }
  return payload;
}

// ─── ATTACH_CHILD_RUN checks 行编辑（严格公共 schema；绝不代填 pass） ────────

export interface AuditCheckDraft {
  id: string;
  scope: "source" | "engine" | "run";
  severity: "info" | "warning" | "error";
  status: "pass" | "fail" | "not-run";
  message: string;
  blocking: boolean;
  observed: string;
  expected: string;
  tolerance: string;
}

export const EMPTY_AUDIT_CHECK_DRAFT: AuditCheckDraft = {
  id: "",
  scope: "run",
  severity: "info",
  status: "not-run",
  message: "",
  blocking: false,
  observed: "",
  expected: "",
  tolerance: "",
};

/** observed/expected：空省略；true/false → boolean；纯数字 → number；否则原文。 */
function parseObservedValue(raw: string): number | string | boolean | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : trimmed;
}

export type AuditCheckParseResult =
  | { ok: true; value: AuditCheck }
  | { ok: false; error: string };

/**
 * 单条 checks 行 → AuditCheck（与服务端 AuditCheckSchema.strict() 一致：
 * id 1-128、scope/severity/status 枚举、message 1-512、blocking 布尔、
 * tolerance 非负数；observed/expected 为 number|string|boolean）。
 * 任何字段非法即 fail closed，由调用方阻止提交。
 */
export function buildAuditCheck(draft: AuditCheckDraft): AuditCheckParseResult {
  const id = draft.id.trim();
  if (id === "") return { ok: false, error: "检查项 id 不能为空" };
  if (id.length > 128) return { ok: false, error: "检查项 id 超过 128 字符" };
  const message = draft.message.trim();
  if (message === "") return { ok: false, error: `检查项 ${id} 的 message 不能为空` };
  if (message.length > 512) return { ok: false, error: `检查项 ${id} 的 message 超过 512 字符` };
  const observed = parseObservedValue(draft.observed);
  const expected = parseObservedValue(draft.expected);
  let tolerance: number | undefined;
  if (draft.tolerance.trim() !== "") {
    const parsed = Number(draft.tolerance.trim());
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { ok: false, error: `检查项 ${id} 的 tolerance 必须为非负数字` };
    }
    tolerance = parsed;
  }
  return {
    ok: true,
    value: {
      id,
      scope: draft.scope,
      severity: draft.severity,
      status: draft.status,
      message,
      blocking: draft.blocking,
      ...(observed === undefined ? {} : { observed }),
      ...(expected === undefined ? {} : { expected }),
      ...(tolerance === undefined ? {} : { tolerance }),
    },
  };
}

/** 全部行 → checks 数组；任一行非法即整体 fail closed（返回首条错误）。 */
export function buildAuditChecks(
  drafts: readonly AuditCheckDraft[],
): { ok: true; checks: AuditCheck[] } | { ok: false; error: string } {
  const checks: AuditCheck[] = [];
  for (const draft of drafts) {
    const result = buildAuditCheck(draft);
    if (!result.ok) return result;
    checks.push(result.value);
  }
  return { ok: true, checks };
}

// ─── 纯展示辅助 ───────────────────────────────────────────────────────────────

/** 顺序录制游标：固定顺序中第一个尚未记录的 breaker（全部已录则 null）。 */
export function nextBreakerToRecord(state: BuffettRunView): BreakerUiId | null {
  const recorded = new Set(state.breakers.map((b) => b.breakerId));
  for (const id of BREAKER_UI_ORDER) {
    if (!recorded.has(id)) return id;
  }
  return null;
}

export const CHILD_STATUSES_ALLOWING_HANDOFF: readonly ChildRunStatusUi[] = [
  "created",
  "running",
  "succeeded",
];

/** canonical 小写 UUID 判定（与 canonical.test 同规则）。 */
export function isLowercaseUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

/**
 * 子运行移交链接：仅 created/running/succeeded 且 childRunId/runId 均为
 * canonical UUID 时生成（failed 不做持久移交）；query 键名与 ModelWorkbench
 * 读取侧逐字一致。
 */
export function childHandoffHref(
  downstream: readonly DownstreamSkillLink[],
  state: BuffettRunView,
  child: ChildRunRecordUi,
): string | null {
  if (!CHILD_STATUSES_ALLOWING_HANDOFF.includes(child.status)) return null;
  const link = downstream.find((d) => d.skillId === child.skillId);
  if (!link) return null;
  if (!isLowercaseUuid(child.childRunId) || !isLowercaseUuid(state.runId)) return null;
  return `${link.href}?parentWorkflowRunId=${state.runId}&workflowChildRunId=${child.childRunId}`;
}

/** 幂等键：每次点击生成（crypto.randomUUID 派生）；约束 [A-Za-z0-9._:-]{8,128}。 */
export function newIdempotencyKey(): string {
  return `ui-${crypto.randomUUID()}`;
}

/** 子运行 ID：每次点击生成（服务端要求 canonical 小写 UUID）。 */
export function newChildRunId(): string {
  return crypto.randomUUID();
}

// ─── 错误视图（服务端错误 envelope 的只读镜像） ───────────────────────────────

export interface BuffettErrorView {
  status: number;
  code: string;
  message: string;
  correlationId?: string;
  retriable?: boolean;
}

export function isRevisionConflict(error: BuffettErrorView): boolean {
  return error.status === 409 && error.code === "WORKFLOW_REVISION_CONFLICT";
}
