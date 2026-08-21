/**
 * WP-2B persistence：investment.buffett-system-flow 的存储端口与稳定错误类型。
 *
 * 纯类型 + 错误目录，无 Supabase / server-only 依赖 —— service.ts 面向该端口编程，
 * 生产适配器是 supabase-store.ts，测试使用对抗性内存实现。
 * ownerId 一律由服务端会话派生（requireUser），绝不来自请求载荷。
 */
import type { BuffettAction, BuffettRunState } from "./definition";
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
 * 存储端口。所有方法按 ownerId 过滤 —— 跨 owner 的 run 与不存在的 run
 * 在端口层面不可区分（owner-only not-found 语义）。
 */
export interface BuffettWorkflowStore {
  findRunByIdempotency(ownerId: string, idempotencyKey: string): Promise<StoredBuffettWorkflowRun | null>;
  getRun(ownerId: string, runId: string): Promise<StoredBuffettWorkflowRun | null>;
  createRun(command: CreateBuffettRunCommand): Promise<StoredBuffettWorkflowRun>;
  applyTransition(command: TransitionBuffettCommand): Promise<StoredBuffettWorkflowRun>;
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
