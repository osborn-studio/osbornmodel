/**
 * WP-2B persistence：investment.buffett-system-flow 的存储端口与稳定错误类型。
 *
 * 纯类型 + 错误目录，无 Supabase / server-only 依赖 —— service.ts 面向该端口编程，
 * 生产适配器是 supabase-store.ts，测试使用对抗性内存实现。
 * ownerId 一律由服务端会话派生（requireUser），绝不来自请求载荷。
 */
import { BUFFETT_WORKFLOW_VERSION, type BuffettAction, type BuffettRunState } from "./definition";
import type { VersionTuple } from "@/lib/playground/types";

/** 已持久化的 workflow run 行（camelCase 投影；state 为内核的精确冻结状态）。 */
export interface StoredBuffettWorkflowRun {
  id: string;
  ownerId: string;
  workflowId: string;
  skillId: string;
  versionTuple: VersionTuple;
  inputSchemaVersion: string;
  idempotencyKey: string;
  requestHash: string;
  state: BuffettRunState;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBuffettRunCommand {
  ownerId: string;
  /** 服务端生成的 runId（UUID）；与 state.runId 一致（RPC postcondition）。 */
  runId: string;
  idempotencyKey: string;
  /** 规范请求哈希（确定性 canonical JSON sha256）。 */
  requestHash: string;
  inputSchemaVersion: string;
  versionTuple: VersionTuple;
  state: BuffettRunState;
}

export interface TransitionBuffettCommand {
  ownerId: string;
  runId: string;
  /** CAS：必须等于数据库当前 revision。 */
  expectedRevision: number;
  /** 恒为 expectedRevision + 1（RPC 强制）。 */
  nextRevision: number;
  idempotencyKey: string;
  /** canonicalJson(action) 的 sha256。 */
  payloadHash: string;
  action: BuffettAction;
  resultingState: BuffettRunState;
}

/**
 * 不可变转移提交结果：transition RPC 的显式类型化返回值
 * （migration 0015：`returns table(run_id, resulting_state, revision, deduplicated)`）。
 * resultingState 是首次成功时插入的不可变 transition 行状态（deduplicated=false），
 * 或既有同键同载荷行的精确不可变快照（deduplicated=true，即使 expectedRevision 过期）。
 * 生产适配器直接消费该结果；转移 RPC 之后绝不回读 workflow_runs。
 */
export interface BuffettTransitionCommit {
  runId: string;
  resultingState: BuffettRunState;
  revision: number;
  deduplicated: boolean;
}

/**
 * 存储端口。所有方法按 ownerId 过滤 —— 跨 owner 的 run 与不存在的 run
 * 在端口层面不可区分（owner-only not-found 语义）。
 */
export interface BuffettWorkflowStore {
  findRunByIdempotency(ownerId: string, idempotencyKey: string): Promise<StoredBuffettWorkflowRun | null>;
  getRun(ownerId: string, runId: string): Promise<StoredBuffettWorkflowRun | null>;
  createRun(command: CreateBuffettRunCommand): Promise<StoredBuffettWorkflowRun>;
  applyTransition(command: TransitionBuffettCommand): Promise<BuffettTransitionCommit>;
}

export type BuffettStoreErrorKind =
  | "IDEMPOTENCY_CONFLICT"
  | "REVISION_CONFLICT"
  | "NOT_FOUND"
  | "DATABASE";

export class BuffettStoreError extends Error {
  constructor(
    public readonly kind: BuffettStoreErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "BuffettStoreError";
  }
}

// ─── 转移 RPC 结果的 fail-closed 校验（生产适配器与测试共用） ────────────────

const WORKFLOW_PHASES = new Set(["P0", "P1", "P2", "P3", "P4", "P5"]);

function isPlainRecordStore(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * 内核状态形状/版本校验（fail-closed）：resultKind、runId、非负整数 revision、
 * 合法 phase、与内核清单一致的 version（含 releaseDigest/inputSchemaVersion）、
 * subject 为 null 或对象、全部集合字段为数组。
 */
export function isValidBuffettRunStateShape(value: unknown): value is BuffettRunState {
  if (!isPlainRecordStore(value)) return false;
  if (value.resultKind !== "workflow-state") return false;
  if (typeof value.runId !== "string" || value.runId === "") return false;
  const revision = value.revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) return false;
  if (typeof value.phase !== "string" || !WORKFLOW_PHASES.has(value.phase)) return false;
  if (typeof value.inputSchemaVersion !== "string" || value.inputSchemaVersion === "") return false;
  const version = value.version;
  if (!isPlainRecordStore(version)) return false;
  if (version.releaseDigest !== BUFFETT_WORKFLOW_VERSION.releaseDigest) return false;
  if (version.skillVersion !== BUFFETT_WORKFLOW_VERSION.skillVersion) return false;
  if (version.inputSchemaVersion !== BUFFETT_WORKFLOW_VERSION.inputSchemaVersion) return false;
  if (value.subject !== null && !isPlainRecordStore(value.subject)) return false;
  for (const key of [
    "knownLimitations", "evidence", "gates", "recommendedSkillIds", "selectedSkillIds",
    "childRuns", "childRunIds", "breakers", "limitations", "overrides", "blockers",
    "transitions", "idempotency", "snapshotCores",
  ]) {
    if (!Array.isArray(value[key])) return false;
  }
  return true;
}

const TRANSITION_COMMIT_ROW_KEYS = new Set(["run_id", "resulting_state", "revision", "deduplicated"]);

/**
 * 严格解析 transition_buffett_workflow_run 的结果集：
 *   * 恰好一行，且只含 run_id/resulting_state/revision/deduplicated 四个键；
 *   * run_id 为与命令一致的 UUID 身份；deduplicated 为布尔；
 *   * revision 为整数且 === resulting_state.revision（重放时 ≤ nextRevision，
 *     首次成功时 === nextRevision）；
 *   * resulting_state 通过内核状态形状/版本校验且 runId 与 run_id 一致。
 * 任何畸形行 fail-closed 为 DATABASE 错误（绝不以部分行构造结果）。
 */
export function parseBuffettTransitionCommit(
  rows: unknown,
  expectedRunId: string,
  expectedNextRevision: number,
): BuffettTransitionCommit {
  const malformed = (): BuffettStoreError =>
    new BuffettStoreError("DATABASE", "transition_buffett_workflow_run 返回了非法结果行（fail-closed）");
  if (!Array.isArray(rows) || rows.length !== 1) throw malformed();
  const row = rows[0];
  if (!isPlainRecordStore(row)) throw malformed();
  for (const key of Object.keys(row)) {
    if (!TRANSITION_COMMIT_ROW_KEYS.has(key)) throw malformed();
  }
  const runId = row.run_id;
  const resultingState = row.resulting_state;
  const revision = row.revision;
  const deduplicated = row.deduplicated;
  if (typeof runId !== "string" || runId !== expectedRunId) throw malformed();
  if (typeof deduplicated !== "boolean") throw malformed();
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision > expectedNextRevision) throw malformed();
  if (!isValidBuffettRunStateShape(resultingState)) throw malformed();
  if (resultingState.runId !== runId || resultingState.revision !== revision) throw malformed();
  if (!deduplicated && revision !== expectedNextRevision) throw malformed();
  return { runId, resultingState, revision, deduplicated };
}
