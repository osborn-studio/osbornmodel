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
import type { AuditCheck } from "@/lib/playground/types";
import {
  BREAKER_ORDER,
  BuffettFlowError,
  canonicalJson,
  sha256Hex,
  type BuffettAction,
  type BuffettRunState,
  type CreateBuffettRunInput,
} from "./definition";
import { applyBuffettTransition, createBuffettRun } from "./reducer";
import {
  BuffettStoreError,
  type BuffettWorkflowStore,
  type StoredBuffettWorkflowRun,
} from "./store";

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

/** 创建输入 schema：fail-closed 结构校验（完备性语义交给内核 P0→P1）。 */
export function validateCreateInput(raw: unknown): CreateBuffettRunInput {
  if (!isPlainRecord(raw)) {
    throw new BuffettServiceError("INVALID_REQUEST", "创建输入必须是对象");
  }
  const subject = raw.subject;
  if (subject !== null && subject !== undefined && !isPlainRecord(subject)) {
    throw new BuffettServiceError("INVALID_REQUEST", "subject 必须为对象或 null");
  }
  return {
    runId: requireString(raw, "runId"),
    idempotencyKey: requireString(raw, "idempotencyKey"),
    inputSchemaVersion: requireString(raw, "inputSchemaVersion"),
    subject: (subject ?? null) as unknown as CreateBuffettRunInput["subject"],
    researchObjective: requireString(raw, "researchObjective"),
    researchScope: requireString(raw, "researchScope"),
    knownLimitations: requireStringArray(raw, "knownLimitations"),
    evidence: raw.evidence as CreateBuffettRunInput["evidence"],
  };
}

/** 动作 schema：fail-closed 判别联合结构校验（拒绝未知/畸形动作类型）。 */
export function validateAction(raw: unknown): BuffettAction {
  if (!isPlainRecord(raw) || typeof raw.type !== "string") {
    throw new BuffettServiceError("INVALID_ACTION", "action 必须为带 type 的对象");
  }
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
      return {
        type: "attach-child-run",
        childRunId: requireString(raw, "childRunId"),
        status,
        ...(raw.checks !== undefined ? { checks: raw.checks as AuditCheck[] } : {}),
      };
    }
    case "record-breaker":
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

/** 规范请求哈希：与内核创建幂等载荷完全相同的字段集合（不含幂等键本身）。 */
export function computeCreateRequestHash(input: CreateBuffettRunInput): string {
  return `sha256:${sha256Hex(canonicalJson({
    runId: input.runId,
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
 * 创建（P0）。幂等：同 owner+key+同规范请求 → 返回既有精确状态（deduplicated）；
 * 同 key 不同请求 → CREATE_IDEMPOTENCY_CONFLICT。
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
  requireStoredState(stored, state, "create");
  return {
    state: stored.state,
    runId: stored.id,
    revision: stored.revision,
    deduplicated: false,
  };
}

/** owner-scoped 读取：跨 owner 与不存在不可区分（RUN_NOT_FOUND）。 */
export async function getBuffettWorkflowRun(input: {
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
 * 转移。优先级（与内核一致）：同 key 同载荷精确重放（即使 expectedRevision
 * 过期）> 同 key 异载荷 TRANSITION_IDEMPOTENCY_CONFLICT > WORKFLOW_REVISION_CONFLICT
 * > 内核 phase/action 错误。竞态落败（REVISION_CONFLICT）时重读并经内核幂等重放。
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

  const commit = async (): Promise<BuffettTransitionResult> => {
    let stored: StoredBuffettWorkflowRun;
    try {
      stored = await input.store.applyTransition({
        ownerId: input.ownerId,
        runId: run!.id,
        expectedRevision: run!.revision,
        nextRevision: run!.revision + 1,
        idempotencyKey: input.idempotencyKey,
        payloadHash,
        action,
        resultingState: next,
      });
    } catch (error) {
      if (error instanceof BuffettStoreError && error.kind === "REVISION_CONFLICT") {
        // CAS 竞态：另一并发动作先提交。重读当前状态并经内核幂等重放裁决。
        let fresh: StoredBuffettWorkflowRun | null = null;
        try {
          fresh = await input.store.getRun(input.ownerId, input.runId);
        } catch (rereadError) {
          wrapStoreError(rereadError);
        }
        if (!fresh) {
          throw new BuffettServiceError("RUN_NOT_FOUND", "workflow run 不存在");
        }
        let replayed: BuffettRunState;
        try {
          replayed = applyBuffettTransition(fresh.state, action, {
            expectedRevision: input.expectedRevision,
            idempotencyKey: input.idempotencyKey,
          });
        } catch (replayError) {
          if (replayError instanceof BuffettFlowError) {
            throw new BuffettServiceError(
              coreToServiceCode(replayError.code),
              replayError.message,
              replayError.code,
            );
          }
          throw replayError;
        }
        return {
          state: replayed,
          runId: fresh.id,
          revision: replayed.revision,
          deduplicated: true,
        };
      }
      if (error instanceof BuffettStoreError && error.kind === "IDEMPOTENCY_CONFLICT") {
        throw new BuffettServiceError(
          "TRANSITION_IDEMPOTENCY_CONFLICT",
          "idempotencyKey 已用于不同的动作载荷",
        );
      }
      wrapStoreError(error);
    }
    requireStoredState(stored, next, "transition");
    return {
      state: stored.state,
      runId: stored.id,
      revision: stored.revision,
      deduplicated: false,
    };
  };

  // 重放路径：内核已从当前状态取回精确先前结果（revision <= 当前）。
  // 此时无需写库（transition 行已存在）；直接返回去重结果。
  if (next.revision <= run.revision) {
    return {
      state: next,
      runId: run.id,
      revision: next.revision,
      deduplicated: true,
    };
  }
  return commit();
}
