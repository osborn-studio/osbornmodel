/**
 * WP-2B persistence：Buffett workflow 应用服务（纯逻辑，面向 BuffettWorkflowStore 端口）。
 *
 * 职责：
 *   * ownerId 只由服务端会话派生并显式传入 —— 服务层从不接受载荷中的 owner。
 *   * 幂等键格式校验；输入/动作 schema fail-closed（先于内核与存储拒绝畸形载荷）。
 *   * 用已验收内核 createBuffettRun / applyBuffettTransition 计算结果；
 *     确定性 canonical request/payload 哈希驱动存储层幂等。
 *   * 把内核 revision / idempotency / phase 错误转换为稳定 typed service errors。
 *   * 返回 deduplicated 标志、精确保留内核状态（不重算、不改写）。
 *   * owner-only not-found 语义：跨 owner 与不存在不可区分（一律 RUN_NOT_FOUND）。
 *
 * 并发语义：create 与 transition 的去重都由存储/RPC 原子保证（unique 约束 +
 * FOR UPDATE + CAS）；本层在竞态落败时重读并经内核幂等重放取回精确结果。
 */
import { AuditCheckSchema, EvidenceRecordSchema, type AuditCheck, type EvidenceRecord } from "@/lib/playground/types";
import {
  BREAKER_ORDER,
  BuffettFlowError,
  canonicalJson,
  sha256Hex,
  type BuffettAction,
  type BuffettRunState,
  type CreateBuffettRunInput,
  type SubjectIdentity,
} from "./definition";
import { applyBuffettTransition, createBuffettRun } from "./reducer";
import {
  BuffettStoreError,
  type BuffettRunSummary,
  type BuffettTransitionCommit,
  type BuffettWorkflowStore,
  type StoredBuffettWorkflowRun,
} from "./store";

// ─── 严格共享 schema（zod strict：拒绝未知字段；非完备性仍交给内核/gate） ────

const StrictEvidenceRecordSchema = EvidenceRecordSchema.strict();
const StrictAuditCheckSchema = AuditCheckSchema.strict();

// ─── 稳定服务错误目录 ─────────────────────────────────────────────────────────

export type BuffettServiceErrorCode =
  | "INVALID_IDEMPOTENCY_KEY"
  | "INVALID_REQUEST"
  | "INVALID_ACTION"
  | "RUN_NOT_FOUND"
  | "CREATE_IDEMPOTENCY_CONFLICT"
  | "TRANSITION_IDEMPOTENCY_CONFLICT"
  | "WORKFLOW_REVISION_CONFLICT"
  | "STORE_UNAVAILABLE"
  | "STATE_INCONSISTENT";

/** 内核错误码 → 稳定服务错误码（fail-closed；未知内核码一律 INVALID_ACTION）。 */
const CORE_ERROR_MAP: Record<string, BuffettServiceErrorCode> = {
  WORKFLOW_REVISION_CONFLICT: "WORKFLOW_REVISION_CONFLICT",
  IDEMPOTENCY_KEY_CONFLICT: "TRANSITION_IDEMPOTENCY_CONFLICT",
  INVALID_INPUT: "INVALID_REQUEST",
  INVALID_INPUT_SCHEMA_VERSION: "INVALID_REQUEST",
};

function coreToServiceCode(code: string): BuffettServiceErrorCode {
  return CORE_ERROR_MAP[code] ?? "INVALID_ACTION";
}

const HTTP_STATUS: Record<BuffettServiceErrorCode, 400 | 403 | 404 | 409 | 422 | 500 | 503> = {
  INVALID_IDEMPOTENCY_KEY: 400,
  INVALID_REQUEST: 400,
  INVALID_ACTION: 422,
  RUN_NOT_FOUND: 404,
  CREATE_IDEMPOTENCY_CONFLICT: 409,
  TRANSITION_IDEMPOTENCY_CONFLICT: 409,
  WORKFLOW_REVISION_CONFLICT: 409,
  STORE_UNAVAILABLE: 503,
  STATE_INCONSISTENT: 500,
};

export class BuffettServiceError extends Error {
  readonly code: BuffettServiceErrorCode;
  readonly httpStatus: number;
  /** 触发本错误的内核错误码（如有）；保持原始 typed 语义供调用方审计。 */
  readonly coreCode: string | undefined;

  constructor(code: BuffettServiceErrorCode, message: string, coreCode?: string) {
    super(message);
    this.name = "BuffettServiceError";
    this.code = code;
    this.httpStatus = HTTP_STATUS[code];
    this.coreCode = coreCode;
  }
}

// ─── 校验（fail-closed） ──────────────────────────────────────────────────────

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:\-]{8,128}$/;

export function validateIdempotencyKey(key: string): void {
  if (typeof key !== "string" || !IDEMPOTENCY_KEY_RE.test(key)) {
    throw new BuffettServiceError(
      "INVALID_IDEMPOTENCY_KEY",
      "idempotencyKey 必须为 8-128 位字母、数字或 . _ : -",
    );
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(payload: Record<string, unknown>, field: string): string {
  const value = payload[field];
  if (typeof value !== "string") {
    throw new BuffettServiceError("INVALID_REQUEST", `${field} 必须为字符串`);
  }
  return value;
}

function requireStringArray(payload: Record<string, unknown>, field: string): string[] {
  const value = payload[field];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new BuffettServiceError("INVALID_REQUEST", `${field} 必须为字符串数组`);
  }
  return value as string[];
}

/** 拒绝未知字段：载荷只允许白名单键（fail-closed；未知键绝不进入哈希或存储）。 */
function rejectUnknownKeys(
  payload: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  label: string,
  code: "INVALID_REQUEST" | "INVALID_ACTION" = "INVALID_REQUEST",
): void {
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) {
      throw new BuffettServiceError(code, `${label} 含未知字段：${key}`);
    }
  }
}

// ─── subject：真实嵌套字段键校验（永不使用点号查找字符串） ───────────────────

const SUBJECT_KEYS = ["entityId", "entityName", "valuationDate", "currency", "unit"] as const;
const SUBJECT_KEY_SET = new Set<string>(SUBJECT_KEYS);

/**
 * subject 结构校验：null（内核 P0 允许）或只含已知嵌套字段键的对象；
 * 已提供字段必须为字符串。字段缺失/空值等不完备语义与已验收内核一致
 * （complete-identity / G2 经 subjectIdentityDefects 拒绝），本层不改写。
 */
export function validateSubject(raw: unknown): SubjectIdentity | null {
  if (raw === null || raw === undefined) return null;
  if (!isPlainRecord(raw)) {
    throw new BuffettServiceError("INVALID_REQUEST", "subject 必须为对象或 null");
  }
  rejectUnknownKeys(raw, SUBJECT_KEY_SET, "subject");
  const subject: Partial<Record<(typeof SUBJECT_KEYS)[number], string>> = {};
  for (const key of SUBJECT_KEYS) {
    if (key in raw) {
      if (typeof raw[key] !== "string") {
        throw new BuffettServiceError("INVALID_REQUEST", `subject.${key} 必须为字符串`);
      }
      subject[key] = raw[key] as string;
    }
  }
  return subject as SubjectIdentity;
}

/** 证据数组：每条 EvidenceRecord 经严格共享 schema 校验（拒绝未知/畸形字段）。 */
export function validateEvidence(raw: unknown): EvidenceRecord[] {
  if (!Array.isArray(raw)) {
    throw new BuffettServiceError("INVALID_REQUEST", "evidence 必须为数组");
  }
  return raw.map((item, index) => {
    const parsed = StrictEvidenceRecordSchema.safeParse(item);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new BuffettServiceError(
        "INVALID_REQUEST",
        `evidence[${index}] 结构非法：${issue ? `${issue.path.join(".") || "root"}: ${issue.message}` : "未知缺陷"}`,
      );
    }
    return parsed.data as EvidenceRecord;
  });
}

/** attach-child-run.checks：每条 AuditCheck 经严格共享 schema 校验。 */
export function validateChecks(raw: unknown): AuditCheck[] {
  if (!Array.isArray(raw)) {
    throw new BuffettServiceError("INVALID_ACTION", "checks 必须为数组");
  }
  return raw.map((item, index) => {
    const parsed = StrictAuditCheckSchema.safeParse(item);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new BuffettServiceError(
        "INVALID_ACTION",
        `checks[${index}] 结构非法：${issue ? `${issue.path.join(".") || "root"}: ${issue.message}` : "未知缺陷"}`,
      );
    }
    return parsed.data as AuditCheck;
  });
}

/** terminalShare：提供时必须为 [0,1] 内的有限数值。 */
function validateTerminalShare(raw: unknown): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 1) {
    throw new BuffettServiceError("INVALID_ACTION", "terminalShare 必须为 [0,1] 内的有限数值");
  }
  return raw;
}

const CREATE_INPUT_KEY_SET = new Set([
  "runId", "idempotencyKey", "inputSchemaVersion", "subject",
  "researchObjective", "researchScope", "knownLimitations", "evidence",
]);

/**
 * 创建输入 schema：fail-closed 结构校验 —— 未知字段拒绝；subject 按真实嵌套
 * 字段键严格校验（null/incomplete 允许，与内核 P0 语义一致）；每条 evidence
 * 经严格共享 schema；完备性语义交给内核 P0→P1 与 G2。
 */
export function validateCreateInput(raw: unknown): CreateBuffettRunInput {
  if (!isPlainRecord(raw)) {
    throw new BuffettServiceError("INVALID_REQUEST", "创建输入必须是对象");
  }
  rejectUnknownKeys(raw, CREATE_INPUT_KEY_SET, "创建输入");
  return {
    runId: requireString(raw, "runId"),
    idempotencyKey: requireString(raw, "idempotencyKey"),
    inputSchemaVersion: requireString(raw, "inputSchemaVersion"),
    // 内核运行时允许 subject 为 null（P0 暂存；类型沿用内核声明的窄类型）。
    subject: validateSubject(raw.subject) as CreateBuffettRunInput["subject"],
    researchObjective: requireString(raw, "researchObjective"),
    researchScope: requireString(raw, "researchScope"),
    knownLimitations: requireStringArray(raw, "knownLimitations"),
    evidence: validateEvidence(raw.evidence),
  };
}

/** 各动作变体的白名单键（type 之外的键集，未列出的键一律拒绝）。 */
const ACTION_KEY_SETS: Record<string, ReadonlySet<string>> = {
  "complete-identity": new Set(["type"]),
  "enter-p4": new Set(["type"]),
  "evaluate-gate": new Set(["type", "gate"]),
  "select-skills": new Set(["type", "skillIds"]),
  "create-child-run": new Set(["type", "childRunId", "skillId", "mode"]),
  "attach-child-run": new Set(["type", "childRunId", "status", "checks", "terminalShare"]),
  "record-breaker": new Set(["type", "breakerId", "status", "note"]),
  "record-limitation": new Set(["type", "text"]),
  "override-g3": new Set(["type", "operator", "timestamp", "reason", "remainingRisks"]),
};

/** 动作 schema：fail-closed 判别联合结构校验（拒绝未知/畸形动作类型与未知字段）。 */
export function validateAction(raw: unknown): BuffettAction {
  if (!isPlainRecord(raw) || typeof raw.type !== "string") {
    throw new BuffettServiceError("INVALID_ACTION", "action 必须为带 type 的对象");
  }
  const allowed = ACTION_KEY_SETS[raw.type];
  if (!allowed) {
    throw new BuffettServiceError("INVALID_ACTION", `未知动作类型：${String(raw.type)}`);
  }
  rejectUnknownKeys(raw, allowed, "action", "INVALID_ACTION");
  switch (raw.type) {
    case "complete-identity":
    case "enter-p4":
      return { type: raw.type };
    case "evaluate-gate":
      if (raw.gate !== "G2" && raw.gate !== "G3") {
        throw new BuffettServiceError("INVALID_ACTION", "evaluate-gate 需要 G2|G3");
      }
      return { type: "evaluate-gate", gate: raw.gate };
    case "select-skills":
      return { type: "select-skills", skillIds: requireStringArray(raw, "skillIds") };
    case "create-child-run": {
      const mode = raw.mode;
      if (mode !== "draft" && mode !== "sandbox" && mode !== "final") {
        throw new BuffettServiceError("INVALID_ACTION", "create-child-run 需要 draft|sandbox|final");
      }
      return {
        type: "create-child-run",
        childRunId: requireString(raw, "childRunId"),
        skillId: requireString(raw, "skillId"),
        mode,
      };
    }
    case "attach-child-run": {
      const status = raw.status;
      if (status !== "created" && status !== "running" && status !== "succeeded" && status !== "failed") {
        throw new BuffettServiceError("INVALID_ACTION", "attach-child-run 需要合法 status");
      }
      const terminalShare = validateTerminalShare(raw.terminalShare);
      return {
        type: "attach-child-run",
        childRunId: requireString(raw, "childRunId"),
        status,
        ...(raw.checks !== undefined ? { checks: validateChecks(raw.checks) } : {}),
        ...(terminalShare !== undefined ? { terminalShare } : {}),
      };
    }
    case "record-breaker": {
      if (raw.status !== "pass" && raw.status !== "fail") {
        throw new BuffettServiceError("INVALID_ACTION", "record-breaker 需要 pass|fail");
      }
      const breakerId = requireString(raw, "breakerId");
      if (!BREAKER_ORDER.includes(breakerId as never)) {
        throw new BuffettServiceError("INVALID_ACTION", "record-breaker 需要合法 breakerId（T1…T8）");
      }
      return {
        type: "record-breaker",
        breakerId: breakerId as "T1" | "T2" | "T3" | "T4" | "T5" | "T6" | "T7" | "T8",
        status: raw.status,
        ...(raw.note !== undefined ? { note: requireString(raw, "note") } : {}),
      };
    }
    case "record-limitation":
      return { type: "record-limitation", text: requireString(raw, "text") };
    case "override-g3":
      return {
        type: "override-g3",
        operator: requireString(raw, "operator"),
        timestamp: requireString(raw, "timestamp"),
        reason: requireString(raw, "reason"),
        remainingRisks: requireStringArray(raw, "remainingRisks"),
      };
    default:
      throw new BuffettServiceError("INVALID_ACTION", `未知动作类型：${String(raw.type)}`);
  }
}

// ─── 确定性哈希 ───────────────────────────────────────────────────────────────

/**
 * 规范请求哈希：完整规范化后的客户端语义载荷（inputSchemaVersion / subject /
 * researchObjective / researchScope / knownLimitations / evidence）。
 * 不含幂等键本身，也不含 runId —— runId 是服务端在每次尝试时新生成的候选身份，
 * 不是客户端创建请求语义的一部分；把它掺入哈希会让“同 key 同载荷”的重试
 * 误判为 CREATE_IDEMPOTENCY_CONFLICT。胜出的 runId 仍完整保留在持久化状态与
 * 内核创建幂等快照中；owner/workflow/key 唯一约束仍是竞态的唯一裁决者。
 */
export function computeCreateRequestHash(input: CreateBuffettRunInput): string {
  return `sha256:${sha256Hex(canonicalJson({
    inputSchemaVersion: input.inputSchemaVersion,
    subject: input.subject,
    researchObjective: input.researchObjective,
    researchScope: input.researchScope,
    knownLimitations: input.knownLimitations,
    evidence: input.evidence,
  }))}`;
}

/** 规范动作载荷哈希：canonicalJson(action) 的 sha256。 */
export function computeTransitionPayloadHash(action: BuffettAction): string {
  return `sha256:${sha256Hex(canonicalJson(action))}`;
}

// ─── 结果 ─────────────────────────────────────────────────────────────────────

export interface BuffettCreateResult {
  state: BuffettRunState;
  runId: string;
  revision: number;
  deduplicated: boolean;
}

export interface BuffettTransitionResult {
  state: BuffettRunState;
  runId: string;
  revision: number;
  deduplicated: boolean;
}

export interface BuffettGetResult {
  state: BuffettRunState;
  runId: string;
  revision: number;
}

// ─── 服务操作 ─────────────────────────────────────────────────────────────────

function wrapStoreError(error: unknown): never {
  if (error instanceof BuffettServiceError) throw error;
  if (error instanceof BuffettStoreError) {
    if (error.kind === "NOT_FOUND") {
      throw new BuffettServiceError("RUN_NOT_FOUND", "workflow run 不存在");
    }
    if (error.kind === "DATABASE") {
      throw new BuffettServiceError("STORE_UNAVAILABLE", "workflow 存储服务暂不可用");
    }
    // IDEMPOTENCY_CONFLICT / REVISION_CONFLICT：由调用方重读后裁决。
    throw error;
  }
  throw new BuffettServiceError("STORE_UNAVAILABLE", "workflow 存储服务暂不可用");
}

function requireStoredState(run: StoredBuffettWorkflowRun, expected: BuffettRunState, stage: string): void {
  if (
    run.state.revision !== expected.revision ||
    canonicalJson(run.state) !== canonicalJson(expected)
  ) {
    throw new BuffettServiceError(
      "STATE_INCONSISTENT",
      `持久化状态与内核结果不一致（${stage}）`,
    );
  }
}

/**
 * 创建（P0）。幂等：同 owner+key+同客户端语义载荷（规范化哈希不含 runId ——
 * runId 由服务端每次尝试新生成，不参与请求等价判定）→ 返回既有精确状态
 * （deduplicated，且 runId 为原始胜出行）；同 key 不同语义载荷 →
 * CREATE_IDEMPOTENCY_CONFLICT。数据库 owner/workflow/key 唯一约束仍是
 * 并发竞态的最终裁决者。
 */
export async function createBuffettWorkflowRun(input: {
  store: BuffettWorkflowStore;
  ownerId: string;
  runId: string;
  idempotencyKey: string;
  rawCreateInput: unknown;
}): Promise<BuffettCreateResult> {
  validateIdempotencyKey(input.idempotencyKey);
  if (typeof input.ownerId !== "string" || input.ownerId.trim() === "") {
    throw new BuffettServiceError("INVALID_REQUEST", "ownerId 必须由服务端会话派生");
  }
  const createInput = validateCreateInput(input.rawCreateInput);
  createInput.runId = input.runId;
  createInput.idempotencyKey = input.idempotencyKey;

  const requestHash = computeCreateRequestHash(createInput);

  let prior: StoredBuffettWorkflowRun | null;
  try {
    prior = await input.store.findRunByIdempotency(input.ownerId, input.idempotencyKey);
  } catch (error) {
    wrapStoreError(error);
  }
  if (prior) {
    if (prior.requestHash !== requestHash) {
      throw new BuffettServiceError(
        "CREATE_IDEMPOTENCY_CONFLICT",
        "idempotencyKey 已用于不同的创建请求",
      );
    }
    return {
      state: prior.state,
      runId: prior.id,
      revision: prior.revision,
      deduplicated: true,
    };
  }

  let state: BuffettRunState;
  try {
    state = createBuffettRun(createInput);
  } catch (error) {
    if (error instanceof BuffettFlowError) {
      throw new BuffettServiceError(coreToServiceCode(error.code), error.message, error.code);
    }
    throw error;
  }

  let stored: StoredBuffettWorkflowRun;
  try {
    stored = await input.store.createRun({
      ownerId: input.ownerId,
      runId: input.runId,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      inputSchemaVersion: createInput.inputSchemaVersion,
      versionTuple: state.version,
      state,
    });
  } catch (error) {
    if (error instanceof BuffettStoreError && error.kind === "IDEMPOTENCY_CONFLICT") {
      // 竞态：并发同 key 创建已落库。重读裁决：同哈希 → 去重；异哈希 → 冲突。
      let existing: StoredBuffettWorkflowRun | null = null;
      try {
        existing = await input.store.findRunByIdempotency(input.ownerId, input.idempotencyKey);
      } catch (rereadError) {
        wrapStoreError(rereadError);
      }
      if (existing && existing.requestHash === requestHash) {
        return {
          state: existing.state,
          runId: existing.id,
          revision: existing.revision,
          deduplicated: true,
        };
      }
      throw new BuffettServiceError(
        "CREATE_IDEMPOTENCY_CONFLICT",
        "idempotencyKey 已用于不同的创建请求",
      );
    }
    wrapStoreError(error);
  }
  if (stored.id !== input.runId) {
    // 竞态去重：并发同 key 创建已由另一候选 runId 胜出并落库，存储返回既有行。
    // 胜出行与本地候选状态天然不同（runId 不同），按 deduplicated 返回原行。
    return {
      state: stored.state,
      runId: stored.id,
      revision: stored.revision,
      deduplicated: true,
    };
  }
  requireStoredState(stored, state, "create");
  return {
    state: stored.state,
    runId: stored.id,
    revision: stored.revision,
    deduplicated: false,
  };
}

/** owner-scoped 读取：跨 owner 与不存在不可区分（RUN_NOT_FOUND）。 */export async function getBuffettWorkflowRun(input: {
  store: BuffettWorkflowStore;
  ownerId: string;
  runId: string;
}): Promise<BuffettGetResult> {
  let run: StoredBuffettWorkflowRun | null;
  try {
    run = await input.store.getRun(input.ownerId, input.runId);
  } catch (error) {
    wrapStoreError(error);
  }
  if (!run) {
    throw new BuffettServiceError("RUN_NOT_FOUND", "workflow run 不存在");
  }
  return { state: run.state, runId: run.id, revision: run.revision };
}

/**
 * 转移。优先级（与内核/RPC 一致）：同 key 同载荷精确重放（即使 expectedRevision
 * 过期）> 同 key 异载荷 TRANSITION_IDEMPOTENCY_CONFLICT > WORKFLOW_REVISION_CONFLICT
 * > 内核 phase/action 错误。
 *
 * 结果来自 transition RPC 的显式类型化不可变返回
 * （run_id / resulting_state / revision / deduplicated）：首次成功返回插入的
 * 不可变状态；重放返回 workflow_transitions 既有行的精确不可变快照。
 * 转移 RPC 之后不再回读 workflow_runs（无 mutable-head 重放窗口）。
 */
export async function transitionBuffettWorkflowRun(input: {
  store: BuffettWorkflowStore;
  ownerId: string;
  runId: string;
  rawAction: unknown;
  expectedRevision: number;
  idempotencyKey: string;
}): Promise<BuffettTransitionResult> {
  validateIdempotencyKey(input.idempotencyKey);
  if (typeof input.ownerId !== "string" || input.ownerId.trim() === "") {
    throw new BuffettServiceError("INVALID_REQUEST", "ownerId 必须由服务端会话派生");
  }
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
    throw new BuffettServiceError("INVALID_REQUEST", "expectedRevision 必须为非负整数");
  }
  const action = validateAction(input.rawAction);
  const payloadHash = computeTransitionPayloadHash(action);

  let run: StoredBuffettWorkflowRun | null;
  try {
    run = await input.store.getRun(input.ownerId, input.runId);
  } catch (error) {
    wrapStoreError(error);
  }
  if (!run) {
    throw new BuffettServiceError("RUN_NOT_FOUND", "workflow run 不存在");
  }

  // 内核（含幂等重放与内核级 revision 冲突）先于存储；重放时 next.revision
  // 可为小于等于 run.revision 的既有快照 —— RPC 的重放分支不校验载荷身份。
  let next: BuffettRunState;
  try {
    next = applyBuffettTransition(run.state, action, {
      expectedRevision: input.expectedRevision,
      idempotencyKey: input.idempotencyKey,
    });
  } catch (error) {
    if (error instanceof BuffettFlowError) {
      throw new BuffettServiceError(coreToServiceCode(error.code), error.message, error.code);
    }
    throw error;
  }

  let commit: BuffettTransitionCommit;
  try {
    commit = await input.store.applyTransition({
      ownerId: input.ownerId,
      runId: run.id,
      expectedRevision: run.revision,
      nextRevision: run.revision + 1,
      idempotencyKey: input.idempotencyKey,
      payloadHash,
      action,
      resultingState: next,
    });
  } catch (error) {
    // RPC 在锁前与锁后各做一次幂等键裁决：REVISION_CONFLICT 只可能是
    // 同 expectedRevision 下不同 key 的 CAS 落败（或跨 owner not-found 之外的
    // 真实冲突）—— 无需也不再重读 workflow_runs。
    if (error instanceof BuffettStoreError && error.kind === "REVISION_CONFLICT") {
      throw new BuffettServiceError(
        "WORKFLOW_REVISION_CONFLICT",
        "并发转移已先提交（CAS 落败），状态未变更",
      );
    }
    if (error instanceof BuffettStoreError && error.kind === "IDEMPOTENCY_CONFLICT") {
      throw new BuffettServiceError(
        "TRANSITION_IDEMPOTENCY_CONFLICT",
        "idempotencyKey 已用于不同的动作载荷",
      );
    }
    wrapStoreError(error);
  }

  // 不可变提交结果与内核计算的精确一致性审计（重放与首次同一条款）。
  if (
    commit.runId !== run.id ||
    commit.revision !== commit.resultingState.revision ||
    canonicalJson(commit.resultingState) !== canonicalJson(next)
  ) {
    throw new BuffettServiceError(
      "STATE_INCONSISTENT",
      "转移提交结果与内核结果不一致（transition）",
    );
  }
  if (!commit.deduplicated && commit.revision !== run.revision + 1) {
    throw new BuffettServiceError(
      "STATE_INCONSISTENT",
      "首次提交 revision 必须恰为 expectedRevision + 1（transition）",
    );
  }
  return {
    state: commit.resultingState,
    runId: commit.runId,
    revision: commit.revision,
    deduplicated: commit.deduplicated,
  };
}

/**
 * WP-30/31/33：owner-scoped 列表（安全摘要 DTO）。limit 在 HTTP 层之外再次
 * fail-closed 校验（1-25 整数）；存储错误统一映射 STORE_UNAVAILABLE（503）。
 * 绝不返回 request hash / idempotency key / 私有证据正文。
 */
export async function listBuffettWorkflowRuns(input: {
  store: BuffettWorkflowStore;
  ownerId: string;
  limit: number;
}): Promise<BuffettRunSummary[]> {
  if (typeof input.ownerId !== "string" || input.ownerId.trim() === "") {
    throw new BuffettServiceError("INVALID_REQUEST", "ownerId 必须由服务端会话派生");
  }
  if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 25) {
    throw new BuffettServiceError("INVALID_REQUEST", "limit 必须为 1-25 的整数");
  }
  try {
    return await input.store.listRuns({ ownerId: input.ownerId, limit: input.limit });
  } catch (error) {
    wrapStoreError(error);
  }
}
