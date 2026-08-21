/**
 * WP-2B：investment.buffett-system-flow 纯确定性内核 —— 定义与不变量。
 *
 * 规则来源：任务验收规则（valuation-skill-system-v1 §5.3/§6 在本 worktree 不存在，
 * 以验收规则为唯一规格）。本模块只含类型、常量与错误目录：
 * 无 Date.now / Math.random / 网络 / 全局可变状态；证据字符串是惰性存储值，
 * 永远不会被解释为指令、动作、skill 或 gate 选择。
 */
import type {
  AuditCheck,
  Blocker,
  EvidenceRecord,
  GateResult,
  VersionTuple,
  WorkflowPhase,
} from "@/lib/playground/types";
import {
  BLTH_DCF_SKILL_ID,
  CXMT_DOUBLE_BAND_SKILL_ID,
  VALUATION_MODEL_CORE_SKILL_ID,
} from "@/lib/playground/registry";

// ─── 常量 ────────────────────────────────────────────────────────────────────

export const BUFFETT_WORKFLOW_ID = "buffett-system-flow" as const;
export const BUFFETT_INPUT_SCHEMA_VERSION = "1.0.0" as const;

/** 唯一合法的下游估值 skill（与 playground registry 单一来源一致）。 */
export const LEGAL_DOWNSTREAM_SKILL_IDS: readonly string[] = [
  VALUATION_MODEL_CORE_SKILL_ID,
  CXMT_DOUBLE_BAND_SKILL_ID,
  BLTH_DCF_SKILL_ID,
];

export const BREAKER_ORDER: readonly BreakerId[] = [
  "T4",
  "T1",
  "T2",
  "T3",
  "T5",
  "T6",
  "T7",
  "T8",
];

export type BreakerId = "T1" | "T2" | "T3" | "T4" | "T5" | "T6" | "T7" | "T8";

export const BREAKER_LABELS: Readonly<Record<BreakerId, string>> = {
  T1: "circle-of-competence",
  T2: "durable-moat",
  T3: "management-integrity",
  T4: "terminal-share-concentration",
  T5: "margin-of-safety",
  T6: "earnings-power-stability",
  T7: "capital-allocation",
  T8: "price-discipline",
};

/** Buffett workflow 自身版本（与 playground registry workflow 条目一致）。 */
export const BUFFETT_WORKFLOW_VERSION: VersionTuple = {
  skillVersion: "0.1.0",
  engineVersion: "0.0.0",
  inputSchemaVersion: "1.0.0",
  outputSchemaVersion: "1.0.0",
  releaseDigest: "",
};

export const TERMINAL_SHARE_DEFAULT_LIMIT = 0.95;

// ─── 输入 ────────────────────────────────────────────────────────────────────

export interface SubjectIdentity {
  name: string;
  entityId?: string;
  sector?: string;
  domicile?: string;
}

/** subject 完备：name 与（若提供）entityId 均为非空字符串。 */
export function isSubjectComplete(subject: SubjectIdentity | null | undefined): boolean {
  if (!subject) return false;
  if (typeof subject.name !== "string" || subject.name.trim() === "") return false;
  if (subject.entityId !== undefined && subject.entityId.trim() === "") return false;
  return true;
}

export interface CreateBuffettRunInput {
  runId: string;
  /** 创建时可选幂等键；与首次 transition 键空间隔离（前缀 "create:"）。 */
  idempotencyKey?: string;
  inputSchemaVersion: string;
  /** 可为 complete 或 incomplete；incomplete 阻塞 P0→P1。 */
  subject: SubjectIdentity;
  /** 可为 complete 或 incomplete；缺失字段阻塞 G2 与 final child 创建。 */
  evidence: EvidenceRecord[];
}

// ─── 子运行 ──────────────────────────────────────────────────────────────────

export type ChildRunMode = "draft" | "sandbox" | "final";
export type ChildRunStatus = "created" | "running" | "succeeded" | "failed";

export interface ChildRunRecord {
  childRunId: string;
  skillId: string;
  mode: ChildRunMode;
  status: ChildRunStatus;
  checks: AuditCheck[];
  terminalShare?: number;
}

// ─── Breakers / Override / 报告 ──────────────────────────────────────────────

export interface BreakerRecord {
  breakerId: BreakerId;
  /** pass = 未触发；fail = 已触发（trip）。 */
  status: "pass" | "fail";
  note?: string;
}

export interface OverrideRecord {
  operator: string;
  /** 调用方提供的 ISO 8601 时间戳；内核不读取时钟。 */
  timestamp: string;
  reason: string;
  remainingRisks: string[];
}

export type ReportStatus = "pending" | "blocked" | "conditional" | "ready";

export interface TransitionAuditRecord {
  sequence: number;
  revision: number;
  actionType: BuffettActionType;
  idempotencyKey: string;
  canonicalPayload: string;
  fromPhase: WorkflowPhase;
  toPhase: WorkflowPhase;
}

export type BuffettActionType =
  | "complete-identity"
  | "evaluate-gate-g2"
  | "select-skills"
  | "create-child-run"
  | "attach-child-run"
  | "enter-p4"
  | "record-breaker"
  | "record-limitation"
  | "evaluate-gate-g3"
  | "override-g3";

export type BuffettAction =
  | { type: "complete-identity" }
  | { type: "evaluate-gate"; gate: "G2" }
  | { type: "select-skills"; skillIds: string[] }
  | {
      type: "create-child-run";
      childRunId: string;
      skillId: string;
      mode: ChildRunMode;
    }
  | {
      type: "attach-child-run";
      childRunId: string;
      status: ChildRunStatus;
      checks?: AuditCheck[];
      terminalShare?: number;
    }
  | { type: "enter-p4" }
  | {
      type: "record-breaker";
      breakerId: BreakerId;
      status: "pass" | "fail";
      note?: string;
    }
  | { type: "record-limitation"; text: string }
  | { type: "evaluate-gate"; gate: "G3" }
  | {
      type: "override-g3";
      operator: string;
      timestamp: string;
      reason: string;
      remainingRisks: string[];
    };

// ─── 状态 ────────────────────────────────────────────────────────────────────

/** 幂等账目：键 → 规范载荷与生效 revision（重放经 snapshotCores 重建精确结果）。 */
export interface IdempotencyEntry {
  idempotencyKey: string;
  canonicalPayload: string;
  revision: number;
}

/** 带 idempotencyKey 的生效结果快照；core.snapshotCores 恒为空（防递归）。 */
export interface SnapshotCore {
  revision: number;
  core: BuffettRunState;
}

export interface BuffettRunState {
  resultKind: "workflow-state";
  runId: string;
  revision: number;
  version: VersionTuple;
  phase: WorkflowPhase;
  inputSchemaVersion: string;
  subject: SubjectIdentity | null;
  subjectComplete: boolean;
  gates: GateResult[];
  evidence: EvidenceRecord[];
  recommendedSkillIds: string[];
  selectedSkillIds: string[];
  childRuns: ChildRunRecord[];
  childRunIds: string[];
  breakers: BreakerRecord[];
  limitations: string[];
  overrides: OverrideRecord[];
  reportStatus: ReportStatus;
  blockers: Blocker[];
  transitions: TransitionAuditRecord[];
  idempotency: IdempotencyEntry[];
  snapshotCores: SnapshotCore[];
}

// ─── 错误目录 ────────────────────────────────────────────────────────────────

export type BuffettFlowErrorCode =
  | "WORKFLOW_REVISION_CONFLICT"
  | "IDEMPOTENCY_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "INVALID_INPUT_SCHEMA_VERSION"
  | "INVALID_PHASE"
  | "INVALID_ACTION"
  | "SUBJECT_INCOMPLETE"
  | "EVIDENCE_INCOMPLETE"
  | "ILLEGAL_SKILL_ID"
  | "CHILD_SKILL_MISMATCH"
  | "CHILD_RUN_NOT_FOUND"
  | "CHILD_RUN_DUPLICATE"
  | "CHILD_MODE_FORBIDDEN"
  | "BREAKER_OUT_OF_ORDER"
  | "GATE_NOT_EVALUABLE"
  | "OVERRIDE_NOT_ALLOWED"
  | "OVERRIDE_INVALID";

export class BuffettFlowError extends Error {
  readonly code: BuffettFlowErrorCode;
  constructor(code: BuffettFlowErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.name = "BuffettFlowError";
    this.code = code;
  }
}

// ─── 纯工具 ──────────────────────────────────────────────────────────────────

/** 稳定序列化：键排序的规范 JSON，用于幂等载荷比对与审计。 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
    .join(",")}}`;
}

/** 深冻结；strict 模式下对冻结对象的后续写入抛 TypeError。 */
export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  const seen = new Set<object>();
  const walk = (node: object): void => {
    if (seen.has(node)) return;
    seen.add(node);
    Object.freeze(node);
    for (const key of Object.keys(node)) {
      const child = (node as Record<string, unknown>)[key];
      if (child !== null && typeof child === "object") walk(child);
    }
  };
  walk(value as object);
  return value;
}

export const ISO_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** 校验调用方提供的 ISO 8601 时间戳（且为真实日历时间）。 */
export function isIsoTimestamp(value: string): boolean {
  if (!ISO_TIMESTAMP_RE.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
}
