/**
 * WP-2C：transition RPC 结果行的严格本地解码契约（zod strict，fail-closed）。
 *
 * 独立于受保护内核（reducer/gates/definition/evidence）之外的复用解码层：
 * 只做形状/枚举/标量界校验，绝不重算语义；校验通过后原样返回行内对象
 * （零拷贝、零改写）。任何未知键、缺失必需键、非规范身份、非有限数值、
 * 畸形嵌套记录都使整行非法 —— 调用方 fail-closed 为 BuffettStoreError。
 */
import { z } from "zod";
import { BUFFETT_INPUT_SCHEMA_VERSION, BUFFETT_WORKFLOW_VERSION, type BuffettRunState } from "./definition";

/** 规范小写 UUID（拒绝大写/花括号/非 UUID 身份）。 */
export const CANONICAL_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isCanonicalUuid(value: string): boolean {
  return CANONICAL_UUID_RE.test(value);
}

const finiteNumber = z.number().refine((n) => Number.isFinite(n), {
  message: "数值必须有限（拒绝 NaN/Infinity）",
});
const nonnegativeSafeInt = finiteNumber.refine(
  (n) => Number.isSafeInteger(n) && n >= 0,
  { message: "必须为非负安全整数" },
);
const isoTimestamp = z.string().refine(
  (value) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    !Number.isNaN(new Date(value).getTime()),
  { message: "必须为真实 ISO 8601 时间戳" },
);

// ─── 共享子契约（strict：未知键一律拒绝而非剥离） ────────────────────────────

const AuditCheckSchema = z.strictObject({
  id: z.string().min(1).max(128),
  scope: z.enum(["source", "engine", "run"]),
  severity: z.enum(["info", "warning", "error"]),
  status: z.enum(["pass", "fail", "not-run"]),
  observed: z.union([finiteNumber, z.string(), z.boolean()]).optional(),
  expected: z.union([finiteNumber, z.string(), z.boolean()]).optional(),
  tolerance: finiteNumber.refine((n) => n >= 0).optional(),
  message: z.string().min(1).max(512),
  blocking: z.boolean(),
});

const EvidenceRecordSchema = z.strictObject({
  id: z.string().min(1).max(128),
  claim: z.string().min(1),
  value: z.union([finiteNumber, z.string()]).optional(),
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

const GateResultSchema = z.strictObject({
  gate: z.enum(["G2", "G3"]),
  status: z.enum(["pass", "fail", "not-run"]),
  items: z.array(AuditCheckSchema),
});

const BlockerSchema = z.strictObject({
  code: z.string().min(1),
  message: z.string().min(1),
});

/** subject 只做形状校验（含 unit 可选键）；完备性语义由内核 gate 裁决。 */
const SubjectIdentitySchema = z.strictObject({
  entityId: z.string(),
  entityName: z.string(),
  valuationDate: z.string(),
  currency: z.string(),
  unit: z.string().optional(),
});

const ChildRunRecordSchema = z.strictObject({
  childRunId: z.string().min(1),
  skillId: z.string().min(1),
  mode: z.enum(["draft", "sandbox", "final"]),
  status: z.enum(["created", "running", "succeeded", "failed"]),
  checks: z.array(AuditCheckSchema),
  // 核心域：份额 ∈ [0,1]（NaN/Infinity/负数/>1 均非法；语义完备性仍由 G3 裁决）。
  terminalShare: finiteNumber.refine((n) => n >= 0 && n <= 1, {
    message: "terminalShare 必须在 [0,1] 区间内",
  }).optional(),
});

const BreakerRecordSchema = z.strictObject({
  breakerId: z.enum(["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"]),
  status: z.enum(["pass", "fail"]),
  note: z.string().optional(),
});

const OverrideRecordSchema = z.strictObject({
  operator: z.string().min(1),
  timestamp: isoTimestamp,
  reason: z.string().min(1),
  remainingRisks: z.array(z.string()),
});

const TransitionAuditRecordSchema = z.strictObject({
  sequence: nonnegativeSafeInt,
  revision: nonnegativeSafeInt,
  actionType: z.enum([
    "complete-identity",
    "evaluate-gate-g2",
    "select-skills",
    "create-child-run",
    "attach-child-run",
    "enter-p4",
    "record-breaker",
    "record-limitation",
    "evaluate-gate-g3",
    "override-g3",
  ]),
  // 无幂等键的转移审计记录 idempotencyKey 为空串（reducer 契约）。
  idempotencyKey: z.string(),
  canonicalPayload: z.string(),
  fromPhase: z.enum(["P0", "P1", "P2", "P3", "P4", "P5"]),
  toPhase: z.enum(["P0", "P1", "P2", "P3", "P4", "P5"]),
});

const IdempotencyEntrySchema = z.strictObject({
  idempotencyKey: z.string().min(1),
  canonicalPayload: z.string(),
  revision: nonnegativeSafeInt,
});

/**
 * 严格完备 VersionTuple：恰为内核清单的五个键（skill/engine/input/output
 * schema 版本 + releaseDigest，全部语义化版本 / sha256 摘要格式），且逐一
 * 等于 BUFFETT_WORKFLOW_VERSION —— 任何篡改或注入多余版本键都非法。
 */
const VersionTupleStrictSchema = z
  .strictObject({
    skillVersion: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/),
    engineVersion: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/),
    inputSchemaVersion: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/),
    outputSchemaVersion: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$/),
    releaseDigest: z.string().regex(/^(sha256:)?[0-9a-f]{64}$/),
  })
  .refine(
    (version) =>
      version.skillVersion === BUFFETT_WORKFLOW_VERSION.skillVersion &&
      version.engineVersion === BUFFETT_WORKFLOW_VERSION.engineVersion &&
      version.inputSchemaVersion === BUFFETT_WORKFLOW_VERSION.inputSchemaVersion &&
      version.outputSchemaVersion === BUFFETT_WORKFLOW_VERSION.outputSchemaVersion &&
      version.releaseDigest === BUFFETT_WORKFLOW_VERSION.releaseDigest,
    { message: "version 必须与内核 BUFFETT_WORKFLOW_VERSION 完全一致" },
  );

/**
 * 完整递归 BuffettRunState 契约。nested=true 用于 snapshotCores 内层 core：
 * 内层 core 的 snapshotCores 恒为空（防递归）。
 */
function makeRunStateSchema(nested: boolean): z.ZodType<BuffettRunState> {
  const stateSchema: z.ZodType<BuffettRunState> = z.strictObject({
    resultKind: z.literal("workflow-state"),
    runId: z.string().regex(CANONICAL_UUID_RE, "runId 必须为规范小写 UUID"),
    revision: nonnegativeSafeInt,
    version: VersionTupleStrictSchema,
    phase: z.enum(["P0", "P1", "P2", "P3", "P4", "P5"]),
    inputSchemaVersion: z.literal(BUFFETT_INPUT_SCHEMA_VERSION),
    subject: SubjectIdentitySchema.nullable(),
    subjectComplete: z.boolean(),
    researchObjective: z.string(),
    researchScope: z.string(),
    knownLimitations: z.array(z.string()),
    gates: z.array(GateResultSchema),
    evidence: z.array(EvidenceRecordSchema),
    recommendedSkillIds: z.array(z.string()),
    selectedSkillIds: z.array(z.string()),
    childRuns: z.array(ChildRunRecordSchema),
    childRunIds: z.array(z.string()),
    breakers: z.array(BreakerRecordSchema),
    limitations: z.array(z.string()),
    overrides: z.array(OverrideRecordSchema),
    reportStatus: z.enum(["pending", "blocked", "conditional", "ready"]),
    blockers: z.array(BlockerSchema),
    transitions: z.array(TransitionAuditRecordSchema),
    idempotency: z.array(IdempotencyEntrySchema),
    snapshotCores: nested
      ? z.array(z.lazy(() => SnapshotCoreSchema)).max(0)
      : z.array(z.lazy(() => SnapshotCoreSchema)),
  });
  if (nested) return stateSchema;
  // 仅根状态做关系完整性（superRefine）：snapshotCores 与顶层 run 的关系不变量。
  // 形状层已保证 revision 为非负安全整数、内层 core.snapshotCores 为空；此处
  // 追加：快照 revision === core.revision、core.runId === 顶层 runId、快照
  // revision 唯一且严格递增、不超过顶层 revision、身份/版本与顶层 run 一致。
  // 依旧零改写：通过即原样返回。
  return stateSchema.superRefine((state, ctx) => {
    const snapshots = state.snapshotCores;
    const fail = (message: string): void => {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["snapshotCores"], message });
    };
    for (let i = 0; i < snapshots.length; i += 1) {
      const snap = snapshots[i]!;
      if (snap.revision !== snap.core.revision) {
        fail(`snapshotCores[${i}].revision 必须等于 core.revision`);
        return;
      }
      if (snap.core.runId !== state.runId) {
        fail(`snapshotCores[${i}].core.runId 必须与顶层 runId 一致`);
        return;
      }
      if (snap.core.snapshotCores.length !== 0) {
        fail(`snapshotCores[${i}].core.snapshotCores 必须为空`);
        return;
      }
      if (
        snap.core.resultKind !== state.resultKind ||
        snap.core.inputSchemaVersion !== state.inputSchemaVersion ||
        snap.core.version.skillVersion !== state.version.skillVersion ||
        snap.core.version.engineVersion !== state.version.engineVersion ||
        snap.core.version.inputSchemaVersion !== state.version.inputSchemaVersion ||
        snap.core.version.outputSchemaVersion !== state.version.outputSchemaVersion ||
        snap.core.version.releaseDigest !== state.version.releaseDigest
      ) {
        fail(`snapshotCores[${i}].core 身份/版本必须与顶层 run 一致`);
        return;
      }
      if (snap.revision > state.revision) {
        fail(`snapshotCores[${i}].revision 不得超过顶层 revision`);
        return;
      }
      if (i > 0 && snapshots[i - 1]!.revision >= snap.revision) {
        fail("snapshotCores 的 revision 必须唯一且严格递增");
        return;
      }
    }
  });
}

const SnapshotCoreSchema = z.strictObject({
  revision: nonnegativeSafeInt,
  core: z.lazy(() => makeRunStateSchema(true)),
});

/** 顶层 RPC 状态 schema（snapshotCores 允许非空，内层 core 递归严格校验）。 */
export const BuffettRunStateRpcSchema = makeRunStateSchema(false);
