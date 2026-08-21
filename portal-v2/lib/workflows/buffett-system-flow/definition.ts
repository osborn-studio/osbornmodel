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

export const TERMINAL_SHARE_DEFAULT_LIMIT = 0.95;

// ─── 不可变版本清单与确定性 releaseDigest ────────────────────────────────────

/** 纯 sha256（无 node:crypto / WebCrypto 依赖；内核保持确定性且可在任意 runtime 运行）。 */
export function sha256Hex(message: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = new TextEncoder().encode(message);
  const l = bytes.length;
  const bitLenHi = Math.floor((l / 0x20000000) | 0);
  const bitLenLo = (l << 3) >>> 0;
  const padded = new Uint8Array((((l + 8) >> 6) + 1) << 6);
  padded.set(bytes);
  padded[l] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, bitLenHi);
  dv.setUint32(padded.length - 4, bitLenLo);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number): number => ((x >>> n) | (x << (32 - n))) >>> 0;
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * 规范清单（不含自身 digest，避免自指）：workflowId、skillId、各版本、
 * breaker 顺序、terminal-share 阈值与允许的下游 child skills。
 */
export interface BuffettWorkflowManifest {
  workflowId: string;
  skillId: string;
  skillVersion: string;
  engineVersion: string;
  inputSchemaVersion: string;
  outputSchemaVersion: string;
  breakerOrder: readonly string[];
  terminalShareLimit: number;
  allowedChildSkills: readonly string[];
}

export const BUFFETT_WORKFLOW_SKILL_ID = "investment.buffett-system-flow" as const;

export const BUFFETT_WORKFLOW_MANIFEST: BuffettWorkflowManifest = deepFreeze({
  workflowId: BUFFETT_WORKFLOW_ID,
  skillId: BUFFETT_WORKFLOW_SKILL_ID,
  skillVersion: "0.1.0",
  engineVersion: "0.1.0",
  inputSchemaVersion: BUFFETT_INPUT_SCHEMA_VERSION,
  outputSchemaVersion: "1.0.0",
  breakerOrder: BREAKER_ORDER,
  terminalShareLimit: TERMINAL_SHARE_DEFAULT_LIMIT,
  allowedChildSkills: LEGAL_DOWNSTREAM_SKILL_IDS,
});

/** digest = "sha256:" + sha256(canonicalJson(manifest))；确定、可独立重算、非自指。 */
export function computeBuffettReleaseDigest(manifest: BuffettWorkflowManifest = BUFFETT_WORKFLOW_MANIFEST): string {
  return `sha256:${sha256Hex(canonicalJson(manifest))}`;
}

/** Buffett workflow 自身版本（由不可变清单确定性导出）。 */
export const BUFFETT_WORKFLOW_VERSION: VersionTuple = {
  skillVersion: BUFFETT_WORKFLOW_MANIFEST.skillVersion,
  engineVersion: BUFFETT_WORKFLOW_MANIFEST.engineVersion,
  inputSchemaVersion: BUFFETT_WORKFLOW_MANIFEST.inputSchemaVersion,
  outputSchemaVersion: BUFFETT_WORKFLOW_MANIFEST.outputSchemaVersion,
  releaseDigest: computeBuffettReleaseDigest(),
};

// ─── 输入 ────────────────────────────────────────────────────────────────────

/** §5.3 创建契约的主体身份：entityId/entityName/valuationDate/currency 必填，unit 可选。 */
export interface SubjectIdentity {
  entityId: string;
  entityName: string;
  valuationDate: string;
  currency: string;
  unit?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

/** 真实日历日（YYYY-MM-DD，拒绝 2026-02-31 之类）。 */
export function isRealCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** subject 完备：entityId/entityName 非空、valuationDate 真实、currency 大写三字母、unit（若提供）非空。 */
export function isSubjectComplete(subject: SubjectIdentity | null | undefined): boolean {
  return subjectIdentityDefects(subject).length === 0;
}

/** subject 字段缺陷目录（complete-identity 与 G2 共用同一判定）。 */
export function subjectIdentityDefects(
  subject: SubjectIdentity | null | undefined,
): Array<{ code: string; message: string }> {
  if (!subject || typeof subject !== "object") {
    return [{ code: "SUBJECT_MISSING", message: "subject 缺失" }];
  }
  const defects: Array<{ code: string; message: string }> = [];
  if (typeof subject.entityId !== "string" || subject.entityId.trim() === "") {
    defects.push({ code: "SUBJECT_ENTITY_ID_MISSING", message: "subject.entityId 为空" });
  }
  if (typeof subject.entityName !== "string" || subject.entityName.trim() === "") {
    defects.push({ code: "SUBJECT_ENTITY_NAME_MISSING", message: "subject.entityName 为空" });
  }
  if (typeof subject.valuationDate !== "string" || !isRealCalendarDate(subject.valuationDate)) {
    defects.push({ code: "SUBJECT_VALUATION_DATE_INVALID", message: "subject.valuationDate 须为真实 YYYY-MM-DD" });
  }
  if (typeof subject.currency !== "string" || !CURRENCY_RE.test(subject.currency)) {
    defects.push({ code: "SUBJECT_CURRENCY_INVALID", message: "subject.currency 须为大写三字母代码" });
  }
  if (subject.unit !== undefined && (typeof subject.unit !== "string" || subject.unit.trim() === "")) {
    defects.push({ code: "SUBJECT_UNIT_EMPTY", message: "subject.unit 提供时不得为空" });
  }
  return defects;
}

export interface CreateBuffettRunInput {
  runId: string;
  /** 创建时可选幂等键；与首次 transition 键空间隔离（前缀 "create:"）。 */
  idempotencyKey?: string;
  inputSchemaVersion: string;
  /** 可为 complete 或 incomplete；incomplete 阻塞 P0→P1。 */
  subject: SubjectIdentity;
  /** 非空研究目标；P0 可暂存空值，complete-identity 时校验。 */
  researchObjective: string;
  /** 非空研究范围；P0 可暂存空值，complete-identity 时校验。 */
  researchScope: string;
  /** 显式已知局限（非空字符串数组；空数组允许）。 */
  knownLimitations: string[];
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
  researchObjective: string;
  researchScope: string;
  knownLimitations: string[];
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
  | "SKILL_NOT_SELECTED"
  | "ENTER_P4_BLOCKED"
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
