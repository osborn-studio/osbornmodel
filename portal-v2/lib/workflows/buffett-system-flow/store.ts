/**
 * WP-2B persistence：investment.buffett-system-flow 的存储端口与稳定错误类型。
 *
 * 纯类型 + 错误目录，无 Supabase / server-only 依赖 —— service.ts 面向该端口编程，
 * 生产适配器是 supabase-store.ts，测试使用对抗性内存实现。
 * ownerId 一律由服务端会话派生（requireUser），绝不来自请求载荷。
 */
import { type BuffettAction, type BuffettRunState } from "./definition";
import { BuffettRunStateRpcSchema, isCanonicalUuid } from "./rpc-schema";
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

/**
 * WP-30/31/33：owner 列表摘要 DTO（安全投影，绝不包含 request hash /
 * idempotency key / 私有证据正文）。仅服务端从已解码 state 提炼展示字段。
 */
export interface BuffettRunSummary {
  runId: string;
  skillId: string;
  phase: BuffettRunState["phase"];
  revision: number;
  reportStatus: BuffettRunState["reportStatus"];
  entityId: string | null;
  entityName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BuffettRunListQuery {
  ownerId: string;
  /** 1-25 的严格整数（HTTP 层 fail-closed）。 */
  limit: number;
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
  /** owner-scoped 列表：按 updatedAt/id 稳定倒序返回安全摘要（WP-30/31/33）。 */
  listRuns(query: BuffettRunListQuery): Promise<BuffettRunSummary[]>;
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

// ─── 列表摘要投影（fail-closed；生产适配器与测试共用） ────────────────────────

/**
 * 存储行 → 安全摘要 DTO：state 必须通过完整内核契约（fail-closed，畸形行
 * 绝不进入列表）；只输出展示字段，剥离 request hash / idempotency / 证据正文。
 */
export function toBuffettRunSummary(run: StoredBuffettWorkflowRun): BuffettRunSummary {
  if (!isValidBuffettRunStateShape(run.state)) {
    throw new BuffettStoreError("DATABASE", "workflow run 行 state 非法（listRuns fail-closed）");
  }
  if (run.id !== run.state.runId || run.revision !== run.state.revision) {
    throw new BuffettStoreError("DATABASE", "workflow run 行身份/revision 与 state 不一致（listRuns fail-closed）");
  }
  return {
    runId: run.id,
    skillId: run.skillId,
    phase: run.state.phase,
    revision: run.revision,
    reportStatus: run.state.reportStatus,
    entityId: run.state.subject?.entityId ?? null,
    entityName: run.state.subject?.entityName ?? null,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  };
}

// ─── 转移 RPC 结果的 fail-closed 校验（生产适配器与测试共用） ────────────────

function isPlainRecordStore(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * 内核状态完整递归契约校验（fail-closed）：rpc-schema.ts 的 strict zod 解码层
 * 覆盖全部必需字段、枚举、标量界、数组/对象形状、严格 VersionTuple 与
 * snapshotCores 递归内层（内层 core 的 snapshotCores 恒为空），并在每个对象
 * 层拒绝未知键。校验只读不改：通过即视为原对象的类型收窄。
 */
export function isValidBuffettRunStateShape(value: unknown): value is BuffettRunState {
  return BuffettRunStateRpcSchema.safeParse(value).success;
}

const TRANSITION_COMMIT_ROW_KEYS = new Set(["run_id", "resulting_state", "revision", "deduplicated"]);

/**
 * 严格解析 transition_buffett_workflow_run 的结果集：
 *   * 恰好一行，且只含 run_id/resulting_state/revision/deduplicated 四个键；
 *   * run_id / 命令 runId / state.runId 三方一致且均为规范小写 UUID 身份；
 *   * deduplicated 为严格布尔；revision 为非负安全整数且 === state.revision
 *     （重放时 ≤ nextRevision，首次成功时 === nextRevision）；
 *   * resulting_state 通过完整递归内核状态契约（isValidBuffettRunStateShape）。
 * 任何畸形行 fail-closed 为 DATABASE 错误（绝不以部分行构造结果，
 * 绝不回读 workflow_runs，绝不重算状态语义）。
 */
export function parseBuffettTransitionCommit(
  rows: unknown,
  expectedRunId: string,
  expectedNextRevision: number,
): BuffettTransitionCommit {
  const malformed = (): BuffettStoreError =>
    new BuffettStoreError("DATABASE", "transition_buffett_workflow_run 返回了非法结果行（fail-closed）");
  if (typeof expectedRunId !== "string" || !isCanonicalUuid(expectedRunId)) throw malformed();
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
  if (typeof runId !== "string" || runId !== expectedRunId || !isCanonicalUuid(runId)) throw malformed();
  if (typeof deduplicated !== "boolean") throw malformed();
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision > expectedNextRevision) throw malformed();
  if (!isValidBuffettRunStateShape(resultingState)) throw malformed();
  if (resultingState.runId !== runId || resultingState.revision !== revision) throw malformed();
  if (!deduplicated && revision !== expectedNextRevision) throw malformed();
  return { runId, resultingState, revision, deduplicated };
}
