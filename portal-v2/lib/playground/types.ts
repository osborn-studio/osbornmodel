/**
 * WP-01：估值 Skill 系统共享契约（规格 §5，ADR-VS-001…005）。
 *
 * 本模块只定义类型 + Zod schema + 错误码目录，不含任何公式、UI 或存储逻辑。
 * 一切字段与既有 `ComputeResult`/`ModelDefinition` 保持 additive、向后兼容：
 * 现有引擎不需要修改即可通过 WP-11 的 adapter 进入新 envelope。
 */
import { z } from "zod";

// ─────────────────────────────────────────────────────────────────────────────
// 5.1 版本元组
// ─────────────────────────────────────────────────────────────────────────────

export interface VersionTuple {
  /** OsbornHub/Catalog 不可变 Skill Release 版本。 */
  skillVersion: string;
  /** OsbornModel `releases.json` 中的运行实现版本。 */
  engineVersion: string;
  /** 历史输入迁移用的 schema 版本。 */
  inputSchemaVersion: string;
  /** 历史输出迁移用的 schema 版本。 */
  outputSchemaVersion: string;
  /** 如 `CXMT V7.4`、`BLTH Excel baseline`；无源模型时可省略。 */
  sourceModelVersion?: string;
  /** 运行时 manifest 的内容摘要。 */
  releaseDigest: string;
}

export const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/;

export const VersionTupleSchema = z.object({
  skillVersion: z.string().regex(SEMVER, "skillVersion 必须是语义化版本"),
  engineVersion: z.string().regex(SEMVER, "engineVersion 必须是语义化版本"),
  inputSchemaVersion: z.string().regex(SEMVER),
  outputSchemaVersion: z.string().regex(SEMVER),
  sourceModelVersion: z.string().optional(),
  releaseDigest: z.string().regex(/^(sha256:)?[0-9a-f]{64}$/),
});

// ─────────────────────────────────────────────────────────────────────────────
// 5.2 运行上下文
// ─────────────────────────────────────────────────────────────────────────────

export interface RunContext {
  /** 产生本次 model run 的 Buffett 流程运行（可选）。 */
  parentRunId?: string;
  valuationDate?: string;
  entityId?: string;
  currency?: string;
  unit?: string;
}

function isRealCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export const RunContextSchema = z.object({
  parentRunId: z.string().uuid().optional(),
  valuationDate: z.string().refine(isRealCalendarDate, "日期不存在或不是 YYYY-MM-DD").optional(),
  entityId: z.string().min(1).max(64).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/, "必须是 ISO 4217 字母代码").optional(),
  unit: z.string().min(1).max(64).optional(),
});

// ─────────────────────────────────────────────────────────────────────────────
// 5.5 审计校验 / 5.6 证据记录 / 来源引用
// ─────────────────────────────────────────────────────────────────────────────

export interface AuditCheck {
  id: string;
  scope: "source" | "engine" | "run";
  severity: "info" | "warning" | "error";
  status: "pass" | "fail" | "not-run";
  observed?: number | string | boolean;
  expected?: number | string | boolean;
  tolerance?: number;
  message: string;
  blocking: boolean;
}

export const AuditCheckSchema = z.object({
  id: z.string().min(1).max(128),
  scope: z.enum(["source", "engine", "run"]),
  severity: z.enum(["info", "warning", "error"]),
  status: z.enum(["pass", "fail", "not-run"]),
  observed: z.union([z.number(), z.string(), z.boolean()]).optional(),
  expected: z.union([z.number(), z.string(), z.boolean()]).optional(),
  tolerance: z.number().nonnegative().optional(),
  message: z.string().min(1).max(512),
  blocking: z.boolean(),
});

export interface EvidenceRecord {
  id: string;
  claim: string;
  value?: string | number;
  unit?: string;
  currency?: string;
  period?: string;
  entityScope: string;
  epistemicStatus: "fact" | "assumption" | "inference";
  sourceId: string;
  sourceChecksum?: string;
  accessedAt?: string;
  confidence: "high" | "medium" | "low";
}

export const EvidenceRecordSchema = z.object({
  id: z.string().min(1).max(128),
  claim: z.string().min(1),
  value: z.union([z.string(), z.number()]).optional(),
  unit: z.string().max(64).optional(),
  currency: z.string().length(3).optional(),
  period: z.string().max(32).optional(),
  entityScope: z.string().min(1).max(128),
  epistemicStatus: z.enum(["fact", "assumption", "inference"]),
  sourceId: z.string().min(1).max(128),
  sourceChecksum: z.string().max(128).optional(),
  accessedAt: z.string().optional(),
  confidence: z.enum(["high", "medium", "low"]),
});

export interface SourceReference {
  id: string;
  title: string;
  /** 工作表/范围或报告章节；禁止本机绝对路径。 */
  locator?: string;
  checksum?: string;
  accessScope?: "private-release" | "public";
}

export const SourceReferenceSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().min(1).max(256),
  locator: z.string().max(256).optional(),
  checksum: z.string().max(128).optional(),
  accessScope: z.enum(["private-release", "public"]).optional(),
});

export interface Warning {
  code: string;
  message: string;
}

export const WarningSchema = z.object({
  code: z.string().min(1).max(128),
  message: z.string().min(1).max(512),
});

// ─────────────────────────────────────────────────────────────────────────────
// 5.4 统一结果 envelope（判别联合：valuation / workflow-state）
// ─────────────────────────────────────────────────────────────────────────────

/** 敏感性网格（playground 层；不限定 metric，与 engine 的 irr/moic/perShare 网格解耦）。
 * 无有效解的格点（如 WACC ≤ g）为 null，UI 以「无效」标注（WP-23 0.10.0 起）。 */
export interface SensitivityGrid {
  title: string;
  rowLabel: string;
  colLabel: string;
  rows: number[];
  cols: number[];
  values: (number | null)[][];
  rowFormat?: "pct" | "currency" | "number";
  colFormat?: "pct" | "currency" | "number";
}

export const SensitivityGridSchema = z.object({
  title: z.string().min(1),
  rowLabel: z.string().min(1),
  colLabel: z.string().min(1),
  rows: z.array(z.number()).min(1),
  cols: z.array(z.number()).min(1),
  values: z.array(z.array(z.number().nullable())),
  rowFormat: z.enum(["pct", "currency", "number"]).optional(),
  colFormat: z.enum(["pct", "currency", "number"]).optional(),
});

export interface ValuationSummary {
  enterpriseValue?: number;
  equityValue?: number;
  valuePerShare?: number;
  lowerBound?: number;
  upperBound?: number;
  currency: string;
  unit: string;
}

export interface ValuationRunResult {
  resultKind: "valuation";
  runId: string;
  status: "succeeded" | "blocked" | "failed";
  version: VersionTuple;
  context: RunContext;
  summary: ValuationSummary;
  outputs: Record<string, number>;
  forecast: Array<Record<string, number | string>>;
  sensitivity: SensitivityGrid[];
  checks: AuditCheck[];
  warnings: Warning[];
  sources: SourceReference[];
}

export const ValuationRunResultSchema = z.object({
  resultKind: z.literal("valuation"),
  runId: z.string().min(1),
  status: z.enum(["succeeded", "blocked", "failed"]),
  version: VersionTupleSchema,
  context: RunContextSchema,
  summary: z.object({
    enterpriseValue: z.number().optional(),
    equityValue: z.number().optional(),
    valuePerShare: z.number().optional(),
    lowerBound: z.number().optional(),
    upperBound: z.number().optional(),
    currency: z.string().length(3),
    unit: z.string().min(1),
  }),
  outputs: z.record(z.string(), z.number()),
  forecast: z.array(z.record(z.string(), z.union([z.number(), z.string()]))),
  sensitivity: z.array(SensitivityGridSchema),
  checks: z.array(AuditCheckSchema),
  warnings: z.array(WarningSchema),
  sources: z.array(SourceReferenceSchema),
});

export type WorkflowPhase = "P0" | "P1" | "P2" | "P3" | "P4" | "P5";

export interface GateResult {
  gate: "G2" | "G3";
  status: "pass" | "fail" | "not-run";
  items: AuditCheck[];
}

export interface Blocker {
  code: string;
  message: string;
}

export interface WorkflowRunResult {
  resultKind: "workflow-state";
  runId: string;
  revision: number;
  version: VersionTuple;
  phase: WorkflowPhase;
  gates: GateResult[];
  evidence: EvidenceRecord[];
  recommendedSkillIds: string[];
  childRunIds: string[];
  blockers: Blocker[];
}

export const WorkflowRunResultSchema = z.object({
  resultKind: z.literal("workflow-state"),
  runId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  version: VersionTupleSchema,
  phase: z.enum(["P0", "P1", "P2", "P3", "P4", "P5"]),
  gates: z.array(z.object({
    gate: z.enum(["G2", "G3"]),
    status: z.enum(["pass", "fail", "not-run"]),
    items: z.array(AuditCheckSchema),
  })),
  evidence: z.array(EvidenceRecordSchema),
  recommendedSkillIds: z.array(z.string()),
  childRunIds: z.array(z.string()),
  blockers: z.array(z.object({ code: z.string(), message: z.string() })),
});

export type RunResult = ValuationRunResult | WorkflowRunResult;

export const RunResultSchema = z.discriminatedUnion("resultKind", [
  ValuationRunResultSchema,
  WorkflowRunResultSchema,
]);

/**
 * UI 必须以 `resultKind` 做穷尽匹配。未知 `resultKind` 在编译期（never 分支）
 * 与运行时（本守卫 / RunResultSchema.parse）都必须失败。
 */
export function assertNeverResultKind(value: never): never {
  throw new Error(`unknown resultKind: ${String(value)}`);
}

export function parseRunResult(value: unknown): RunResult {
  return RunResultSchema.parse(value);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5.7 错误码目录（唯一性由 tests/playground/error-codes.test.ts 保证）
// ─────────────────────────────────────────────────────────────────────────────

export type ValuationErrorCode =
  | "WACC_NOT_GREATER_THAN_G"
  | "SHARES_NOT_POSITIVE"
  | "NON_FINITE_INPUT"
  | "NON_FINITE_OUTPUT"
  | "INPUT_MODE_CONFLICT"
  | "FORECAST_PERIOD_INVALID"
  | "CURRENCY_INCONSISTENT"
  | "BS_NOT_BALANCED"
  | "CASH_BRIDGE_MISMATCH"
  | "PATH_SHARES_MISMATCH"
  | "CONFIRMED_BAND_EXCLUDES_PATH"
  | "GATE_BLOCKED"
  | "WORKFLOW_REVISION_CONFLICT"
  | "UNKNOWN_RESULT_KIND";

export const VALUATION_ERROR_CODES: readonly ValuationErrorCode[] = [
  "WACC_NOT_GREATER_THAN_G",
  "SHARES_NOT_POSITIVE",
  "NON_FINITE_INPUT",
  "NON_FINITE_OUTPUT",
  "INPUT_MODE_CONFLICT",
  "FORECAST_PERIOD_INVALID",
  "CURRENCY_INCONSISTENT",
  "BS_NOT_BALANCED",
  "CASH_BRIDGE_MISMATCH",
  "PATH_SHARES_MISMATCH",
  "CONFIRMED_BAND_EXCLUDES_PATH",
  "GATE_BLOCKED",
  "WORKFLOW_REVISION_CONFLICT",
  "UNKNOWN_RESULT_KIND",
];
