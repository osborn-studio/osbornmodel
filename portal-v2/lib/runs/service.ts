import type { ComputeResult, Inputs, ModelDefinition } from "@/lib/engine/types";
import { canonicalDigest } from "@/lib/engine/digest";
import { getActiveRelease, type ReleaseRecord } from "@/lib/engine/versions";
import { validateInputsIncludingTextFields } from "@/lib/engine/text-fields";
import { crossValidateModel } from "@/lib/engine/cross-field";

export type RunStatus = "succeeded" | "failed";
export type ProvenanceStatus = "complete" | "partial" | "not_applicable";

export interface ReplayDiffEntry {
  path: string;
  saved?: unknown;
  replayed?: unknown;
}

/**
 * WP-12 附加的 Skill 运行元数据（migration 0010）。全部可选：不提供时
 * 存储层写 null/默认值，旧行为与旧读取路径完全不变。
 */
export interface SkillRunMetadata {
  skillId: string;
  runtimeKind?: "model" | "workflow";
  parentRunId?: string | null;
  context?: Record<string, unknown> | null;
  versionTuple?: Record<string, unknown> | null;
  checks?: unknown[];
  warnings?: unknown[];
  sourceReferences?: unknown[];
  workflowRevision?: number | null;
  /** WP-2E：Buffett 工作流 handoff 派生列（migration 0016）；旧 run 为 null。 */
  parentWorkflowRunId?: string | null;
  workflowChildRunId?: string | null;
}

export interface StoredRun {
  id: string;
  modelId: string;
  modelVersion: string;
  status: RunStatus;
  requestHash: string;
  createdAt: string;
  result: ComputeResult | null;
  provenanceStatus: ProvenanceStatus;
  replayResult: "not_requested" | "identical" | "drifted" | "unavailable";
  replayDiff: ReplayDiffEntry[];
  replayUnavailableReason: string | null;
  errorCode: string | null;
  safeErrorMessage: string | null;
  /** WP-12 skill-context 列；迁移前的旧 run 为 null/默认值。 */
  skillId?: string | null;
  runtimeKind?: "model" | "workflow";
  parentRunId?: string | null;
  context?: Record<string, unknown> | null;
  versionTuple?: Record<string, unknown> | null;
  checks?: unknown[];
  warnings?: unknown[];
  sourceReferences?: unknown[];
  workflowRevision?: number | null;
  /** WP-2E：Buffett 工作流 handoff 派生列（migration 0016）；旧 run 为 null。 */
  parentWorkflowRunId?: string | null;
  workflowChildRunId?: string | null;
}

export interface RecordRunInput {
  userId: string;
  modelId: string;
  expectedVersion: string;
  idempotencyKey: string;
  status: RunStatus;
  submittedInput: Inputs;
  effectiveInput: Inputs;
  defaultsApplied: Inputs;
  effectiveConfig: Record<string, unknown>;
  requestHash: string;
  inputHash: string;
  outputHash: string | null;
  configHash: string;
  snapshotSetHash: string;
  provenanceHash: string;
  executionManifestHash: string;
  result: ComputeResult | null;
  resultDisplaySummary: Record<string, number> | null;
  inputSchemaVersion: string;
  outputSchemaVersion: string | null;
  runtimeManifest: Record<string, unknown>;
  replayOfRunId: string | null;
  replayResult: "not_requested" | "identical" | "drifted" | "unavailable";
  replayDiff?: ReplayDiffEntry[];
  replayUnavailableReason?: string | null;
  provenanceStatus: ProvenanceStatus;
  errorCode: string | null;
  errorStage: string | null;
  safeErrorMessage: string | null;
  correlationId: string;
  /** WP-12：可选 skill-context 字段（migration 0010）。 */
  skillId?: string | null;
  runtimeKind?: "model" | "workflow" | null;
  parentRunId?: string | null;
  context?: Record<string, unknown> | null;
  versionTuple?: Record<string, unknown> | null;
  checks?: unknown[];
  warnings?: unknown[];
  sourceReferences?: unknown[];
  workflowRevision?: number | null;
}

export interface RunStore {
  findByIdempotency(userId: string, modelId: string, idempotencyKey: string): Promise<StoredRun | null>;
  probeActiveVersion(modelId: string): Promise<string>;
  record(input: RecordRunInput): Promise<StoredRun>;
}

export type RunErrorCode =
  | "INVALID_REQUEST"
  | "IDEMPOTENCY_KEY_REQUIRED"
  | "INPUT_INVALID"
  | "WACC_NOT_GREATER_THAN_G"
  | "SHARES_NOT_POSITIVE"
  | "DATA_SNAPSHOTS_UNSUPPORTED"
  | "MODEL_VERSION_UNAVAILABLE"
  | "RUN_STORE_UNAVAILABLE"
  | "RUN_VERSION_MISMATCH"
  | "IDEMPOTENCY_CONFLICT"
  | "RUN_COMMIT_FAILED"
  | "COMPUTE_FAILED";

export class RunServiceError extends Error {
  constructor(
    public readonly code: RunErrorCode,
    public readonly httpStatus: 400 | 409 | 422 | 500 | 503,
    message: string,
    public readonly stage: "request" | "validation" | "preflight" | "compute" | "commit",
    public readonly retriable: boolean,
    public readonly runId?: string,
    public readonly details?: string[],
  ) {
    super(message);
    this.name = "RunServiceError";
  }
}

export interface PreparedRun {
  release: ReleaseRecord;
  idempotencyKey: string;
  submittedInput: Inputs;
  effectiveInput: Inputs;
  defaultsApplied: Inputs;
  effectiveConfig: Record<string, unknown>;
  runtimeManifest: Record<string, unknown>;
  requestHash: string;
  inputHash: string;
  configHash: string;
  snapshotSetHash: string;
  provenanceHash: string;
}

export interface RunTelemetryEvent {
  event: "model_run";
  correlationId: string;
  runId?: string;
  modelId: string;
  modelVersion: string;
  outcome: "succeeded" | "failed" | "deduplicated";
  stage: "request" | "validation" | "preflight" | "compute" | "commit" | "complete";
  latencyMs: number;
  errorCode?: RunErrorCode;
}

export interface ExecuteRunInput {
  model: ModelDefinition;
  rawInputs: unknown;
  dataSnapshots?: unknown;
  userId: string;
  idempotencyKey: string;
  correlationId: string;
  store: RunStore;
  replayOfRunId?: string | null;
  /** WP-12：由 playground/workflow 路由注入的 skill 运行元数据；缺省不影响现有模型。 */
  skill?: SkillRunMetadata;
  telemetry?: (event: RunTelemetryEvent) => void;
}

export interface ExecuteRunResult {
  runId: string;
  modelId: string;
  modelVersion: string;
  createdAt: string;
  result: ComputeResult;
  provenanceStatus: ProvenanceStatus;
  deduplicated: boolean;
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:\-]{8,128}$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function applyDefaults(
  model: ModelDefinition,
  validatedInput: Inputs,
): { effectiveInput: Inputs; defaultsApplied: Inputs } {
  const effectiveInput: Inputs = {};
  const defaultsApplied: Inputs = {};
  for (const field of model.inputs) {
    const supplied = validatedInput[field.key];
    if (supplied !== undefined) {
      effectiveInput[field.key] = supplied;
    } else {
      effectiveInput[field.key] = field.default;
      defaultsApplied[field.key] = field.default;
    }
  }
  return { effectiveInput, defaultsApplied };
}

function publicInput(model: ModelDefinition, raw: Record<string, unknown>, validated: Inputs): Inputs {
  const submittedInput: Inputs = {};
  for (const field of model.inputs) {
    if (Object.hasOwn(raw, field.key) && validated[field.key] !== undefined) {
      submittedInput[field.key] = validated[field.key];
    }
  }
  return submittedInput;
}

export async function prepareRun(input: {
  model: ModelDefinition;
  rawInputs: unknown;
  idempotencyKey: string;
  /**
   * WP-13 修复：请求级 skill 元数据参与幂等 requestHash，避免同一
   * idempotencyKey 在不同 skill 请求间别名复用。缺省时哈希 payload 与
   * 旧实现逐字节一致（legacy 兼容由 tests/runs/run-service-skill-metadata.test.ts 保证）。
   */
  skill?: SkillRunMetadata;
}): Promise<PreparedRun> {
  const { model, rawInputs, idempotencyKey } = input;
  if (!IDEMPOTENCY_KEY.test(idempotencyKey)) {
    throw new RunServiceError(
      "IDEMPOTENCY_KEY_REQUIRED", 400,
      "idempotencyKey 必须为 8-128 位字母、数字或 . _ : -",
      "request", false,
    );
  }
  if (!isPlainRecord(rawInputs)) {
    throw new RunServiceError("INVALID_REQUEST", 400, "inputs 必须是对象", "request", false);
  }

  const known = new Set(model.inputs.map((field) => field.key));
  const unknown = Object.keys(rawInputs).filter((key) => !known.has(key));
  if (unknown.length > 0) {
    throw new RunServiceError(
      "INPUT_INVALID", 422, "输入校验失败", "validation", false, undefined,
      unknown.map((key) => `${key}: 未知字段`),
    );
  }

  const validation = validateInputsIncludingTextFields(model, rawInputs);
  if (!validation.ok) {
    throw new RunServiceError(
      "INPUT_INVALID", 422, "输入校验失败", "validation", false, undefined, validation.errors,
    );
  }
  // WP-28：跨字段业务约束（如 blth-dcf 的 WACC>g）——有效但违反模型约束 → 422。
  // Fix-5：透传模型声明的 typed error code（WACC_NOT_GREATER_THAN_G /
  // SHARES_NOT_POSITIVE），不再一律折叠为 INPUT_INVALID；无专门 code 的违规仍为 INPUT_INVALID。
  const crossErrors = crossValidateModel(model, validation.data);
  if (crossErrors.length > 0) {
    const typed = crossErrors.find((v) => v.code !== "INPUT_INVALID");
    throw new RunServiceError(
      typed?.code ?? "INPUT_INVALID", 422, "输入校验失败", "validation", false, undefined,
      crossErrors.map((v) => v.message),
    );
  }
  const invalidDates = model.inputs
    .filter((field) => field.type === "date")
    .filter((field) => {
      const value = validation.data[field.key];
      return value !== undefined && (typeof value !== "string" || !validCalendarDate(value));
    })
    .map((field) => `${field.key}: 日期不存在或不是 YYYY-MM-DD`);
  if (invalidDates.length > 0) {
    throw new RunServiceError(
      "INPUT_INVALID", 422, "输入校验失败", "validation", false, undefined, invalidDates,
    );
  }

  const release = getActiveRelease(model.id);
  if (!release || !model.version || model.version !== release.version) {
    throw new RunServiceError(
      "MODEL_VERSION_UNAVAILABLE", 409, "模型版本不可用", "preflight", false,
    );
  }

  const submittedInput = publicInput(model, rawInputs, validation.data);
  const { effectiveInput, defaultsApplied } = applyDefaults(model, validation.data);
  const effectiveConfig: Record<string, unknown> = {
    canonicalization: "jcs-v8-v1",
    currency: model.currency,
    featureFlags: [],
    roundingPolicy: "native-model",
  };
  const runtimeManifest: Record<string, unknown> = {
    applicationCommitSha: process.env.VERCEL_GIT_COMMIT_SHA ?? release.sourceCommitSha,
    deploymentReference: process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_URL ?? "local",
    engineArtifactDigest: release.engineArtifactDigest,
    releaseSourceCommitSha: release.sourceCommitSha,
    runtime: "edge-v8",
    sharedEngineDigest: release.sharedEngineDigest,
  };
  const snapshotSet: unknown[] = [];
  const provenance = { defaultsApplied, status: "not_applicable" };

  // 请求级字段（不含 compute 派生的 checks/warnings/sources）；undefined 字段
  // 省略，保证相同语义请求产生稳定哈希。
  const skillIdentity = input.skill
    ? {
        skillId: input.skill.skillId,
        runtimeKind: input.skill.runtimeKind,
        parentRunId: input.skill.parentRunId ?? undefined,
        context: input.skill.context ?? undefined,
        versionTuple: input.skill.versionTuple ?? undefined,
        workflowRevision: input.skill.workflowRevision ?? undefined,
      }
    : undefined;

  const [requestHash, inputHash, configHash, snapshotSetHash, provenanceHash] = await Promise.all([
    canonicalDigest(
      skillIdentity === undefined
        ? { dataSnapshots: snapshotSet, inputs: submittedInput, modelId: model.id }
        : { dataSnapshots: snapshotSet, inputs: submittedInput, modelId: model.id, skill: skillIdentity },
    ),
    canonicalDigest(effectiveInput),
    canonicalDigest(effectiveConfig),
    canonicalDigest(snapshotSet),
    canonicalDigest(provenance),
  ]);

  return {
    release, idempotencyKey, submittedInput, effectiveInput, defaultsApplied,
    effectiveConfig, runtimeManifest, requestHash, inputHash, configHash,
    snapshotSetHash, provenanceHash,
  };
}

function resultSummary(model: ModelDefinition, result: ComputeResult): Record<string, number> {
  const summary: Record<string, number> = {};
  for (const output of model.outputs) {
    const value = result.outputs[output.key];
    if (typeof value === "number") summary[output.key] = value;
  }
  return summary;
}

function safeTelemetry(
  sink: ExecuteRunInput["telemetry"],
  event: RunTelemetryEvent,
): void {
  if (sink) sink(event);
}

function durationMs(started: number): number {
  return Math.max(0, Math.round(performance.now() - started));
}

function isIdempotencyConflict(error: unknown): boolean {
  if (!isPlainRecord(error)) return false;
  return error.code === "23505" || String(error.message ?? "").includes("IDEMPOTENCY_CONFLICT");
}

/** WP-12：把可选 skill 元数据展开进 record 输入；缺省字段保持 undefined。 */
function skillFields(skill: SkillRunMetadata | undefined) {
  if (!skill) return {};
  return {
    skillId: skill.skillId,
    runtimeKind: skill.runtimeKind ?? null,
    parentRunId: skill.parentRunId ?? null,
    context: skill.context ?? null,
    versionTuple: skill.versionTuple ?? null,
    checks: skill.checks ?? [],
    warnings: skill.warnings ?? [],
    sourceReferences: skill.sourceReferences ?? [],
    workflowRevision: skill.workflowRevision ?? null,
  };
}

/**
 * Fix-2（复审修复）：从计算结果自身携带的审计 envelope（WP-28 起 blth-dcf 的
 * ComputeResult additive 字段）派生 checks / warnings / sourceReferences 与
 * VersionTuple，写入 durable run 共享存储（migration 0010 列），供
 * history / replay / 审计报告读取。数值全部来自已计算的 result，不重算。
 *
 * 仅当路由提供了 skill 身份（skillId 等）且结果携带审计字段时派生；
 * 无审计字段的模型行为与 WP-12 完全一致（request 级元数据原样透传）。
 */
function withDerivedAuditMetadata(
  skill: SkillRunMetadata | undefined,
  release: ReleaseRecord,
  result: ComputeResult,
): SkillRunMetadata | undefined {
  if (!skill) return undefined;
  const envelope = result as ComputeResult & {
    checks?: unknown;
    structuredWarnings?: unknown;
    sources?: unknown;
  };
  const derived = Array.isArray(envelope.checks)
    || Array.isArray(envelope.structuredWarnings)
    || Array.isArray(envelope.sources);
  if (!derived) return skill;
  const base = (skill.versionTuple ?? {}) as Record<string, unknown>;
  return {
    ...skill,
    versionTuple: {
      skillVersion: typeof base.skillVersion === "string" ? base.skillVersion : "0.1.0",
      engineVersion: release.version,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      ...(typeof base.sourceModelVersion === "string" ? { sourceModelVersion: base.sourceModelVersion } : {}),
      releaseDigest: release.engineArtifactDigest,
    },
    checks: Array.isArray(envelope.checks) ? envelope.checks : skill.checks,
    warnings: Array.isArray(envelope.structuredWarnings) ? envelope.structuredWarnings : skill.warnings,
    sourceReferences: Array.isArray(envelope.sources) ? envelope.sources : skill.sourceReferences,
  };
}

async function executeDurableRunCore(input: ExecuteRunInput, started: number): Promise<ExecuteRunResult> {
  if (input.dataSnapshots !== undefined && (!Array.isArray(input.dataSnapshots) || input.dataSnapshots.length > 0)) {
    throw new RunServiceError(
      "DATA_SNAPSHOTS_UNSUPPORTED", 422,
      "当前五个本地确定性模型不接受外部数据快照", "validation", false,
    );
  }
  const prepared = await prepareRun(input);
  const version = prepared.release.version;

  let prior: StoredRun | null;
  try {
    prior = await input.store.findByIdempotency(input.userId, input.model.id, input.idempotencyKey);
  } catch {
    throw new RunServiceError(
      "RUN_STORE_UNAVAILABLE", 503, "运行记录服务暂不可用", "preflight", true,
    );
  }
  if (prior) {
    if (prior.requestHash !== prepared.requestHash) {
      throw new RunServiceError(
        "IDEMPOTENCY_CONFLICT", 409, "idempotencyKey 已用于不同请求", "preflight", false,
      );
    }
    if (prior.status !== "succeeded" || !prior.result) {
      throw new RunServiceError(
        "COMPUTE_FAILED", 500, prior.safeErrorMessage ?? "模型计算失败", "compute", false, prior.id,
      );
    }
    safeTelemetry(input.telemetry, {
      event: "model_run", correlationId: input.correlationId, runId: prior.id,
      modelId: prior.modelId, modelVersion: prior.modelVersion,
      outcome: "deduplicated", stage: "complete", latencyMs: durationMs(started),
    });
    return {
      runId: prior.id, modelId: prior.modelId, modelVersion: prior.modelVersion,
      createdAt: prior.createdAt, result: prior.result,
      provenanceStatus: prior.provenanceStatus, deduplicated: true,
    };
  }

  let databaseVersion: string;
  try {
    databaseVersion = await input.store.probeActiveVersion(input.model.id);
  } catch {
    throw new RunServiceError(
      "RUN_STORE_UNAVAILABLE", 503, "运行记录服务暂不可用", "preflight", true,
    );
  }
  if (databaseVersion !== version) {
    throw new RunServiceError(
      "RUN_VERSION_MISMATCH", 503, "应用与数据库模型版本不一致", "preflight", true,
    );
  }

  let result: ComputeResult;
  let outputHash: string;
  try {
    result = input.model.compute(prepared.effectiveInput);
    outputHash = await canonicalDigest(result);
  } catch {
    const executionManifestHash = await canonicalDigest({
      ...prepared.runtimeManifest,
      configHash: prepared.configHash,
      inputHash: prepared.inputHash,
      outputHash: null,
      snapshotSetHash: prepared.snapshotSetHash,
      status: "failed",
    });
    let failed: StoredRun;
    try {
      failed = await input.store.record({
        userId: input.userId, modelId: input.model.id, expectedVersion: version,
        idempotencyKey: input.idempotencyKey, status: "failed",
        submittedInput: prepared.submittedInput, effectiveInput: prepared.effectiveInput,
        defaultsApplied: prepared.defaultsApplied, effectiveConfig: prepared.effectiveConfig,
        requestHash: prepared.requestHash, inputHash: prepared.inputHash, outputHash: null,
        configHash: prepared.configHash, snapshotSetHash: prepared.snapshotSetHash,
        provenanceHash: prepared.provenanceHash, executionManifestHash,
        result: null, resultDisplaySummary: null,
        inputSchemaVersion: prepared.release.inputSchemaVersion, outputSchemaVersion: null,
        runtimeManifest: prepared.runtimeManifest,
        replayOfRunId: input.replayOfRunId ?? null, replayResult: "not_requested",
        provenanceStatus: "not_applicable", errorCode: "COMPUTE_FAILED",
        errorStage: "compute", safeErrorMessage: "模型计算失败",
        correlationId: input.correlationId,
        ...skillFields(input.skill),
      });
    } catch (error) {
      if (isIdempotencyConflict(error)) {
        throw new RunServiceError(
          "IDEMPOTENCY_CONFLICT", 409, "idempotencyKey 已用于不同请求", "commit", false,
        );
      }
      throw new RunServiceError(
        "RUN_COMMIT_FAILED", 503, "运行记录提交失败", "commit", true,
      );
    }
    throw new RunServiceError(
      "COMPUTE_FAILED", 500, "模型计算失败", "compute", false, failed.id,
    );
  }

  const executionManifestHash = await canonicalDigest({
    ...prepared.runtimeManifest,
    configHash: prepared.configHash,
    inputHash: prepared.inputHash,
    outputHash,
    snapshotSetHash: prepared.snapshotSetHash,
    status: "succeeded",
  });
  let committed: StoredRun;
  try {
    committed = await input.store.record({
      userId: input.userId, modelId: input.model.id, expectedVersion: version,
      idempotencyKey: input.idempotencyKey, status: "succeeded",
      submittedInput: prepared.submittedInput, effectiveInput: prepared.effectiveInput,
      defaultsApplied: prepared.defaultsApplied, effectiveConfig: prepared.effectiveConfig,
      requestHash: prepared.requestHash, inputHash: prepared.inputHash, outputHash,
      configHash: prepared.configHash, snapshotSetHash: prepared.snapshotSetHash,
      provenanceHash: prepared.provenanceHash, executionManifestHash,
      result, resultDisplaySummary: resultSummary(input.model, result),
      inputSchemaVersion: prepared.release.inputSchemaVersion,
      outputSchemaVersion: prepared.release.outputSchemaVersion,
      runtimeManifest: prepared.runtimeManifest,
      replayOfRunId: input.replayOfRunId ?? null, replayResult: "not_requested",
      provenanceStatus: "not_applicable", errorCode: null, errorStage: null,
      safeErrorMessage: null, correlationId: input.correlationId,
      ...skillFields(withDerivedAuditMetadata(input.skill, prepared.release, result)),
    });
  } catch (error) {
    if (isIdempotencyConflict(error)) {
      throw new RunServiceError(
        "IDEMPOTENCY_CONFLICT", 409, "idempotencyKey 已用于不同请求", "commit", false,
      );
    }
    throw new RunServiceError(
      "RUN_COMMIT_FAILED", 503, "运行记录提交失败", "commit", true,
    );
  }
  if (
    committed.status !== "succeeded" || !committed.result ||
    committed.requestHash !== prepared.requestHash || committed.modelVersion !== version
  ) {
    throw new RunServiceError(
      "RUN_COMMIT_FAILED", 503, "运行记录提交校验失败", "commit", true,
    );
  }
  safeTelemetry(input.telemetry, {
    event: "model_run", correlationId: input.correlationId, runId: committed.id,
    modelId: input.model.id, modelVersion: version,
    outcome: "succeeded", stage: "complete", latencyMs: durationMs(started),
  });
  return {
    runId: committed.id, modelId: committed.modelId, modelVersion: committed.modelVersion,
    createdAt: committed.createdAt, result: committed.result,
    provenanceStatus: committed.provenanceStatus, deduplicated: false,
  };
}

export async function executeDurableRun(input: ExecuteRunInput): Promise<ExecuteRunResult> {
  const started = performance.now();
  try {
    return await executeDurableRunCore(input, started);
  } catch (error) {
    if (error instanceof RunServiceError) {
      safeTelemetry(input.telemetry, {
        event: "model_run",
        correlationId: input.correlationId,
        ...(error.runId ? { runId: error.runId } : {}),
        modelId: input.model.id,
        modelVersion: input.model.version ?? "unavailable",
        outcome: "failed",
        stage: error.stage,
        latencyMs: durationMs(started),
        errorCode: error.code,
      });
    }
    throw error;
  }
}
