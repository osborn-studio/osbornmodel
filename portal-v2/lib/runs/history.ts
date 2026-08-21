import type { ComputeResult, Inputs } from "@/lib/engine/types";
import { canonicalDigest } from "@/lib/engine/digest";
import { getModel } from "@/lib/engine/registry";
import { getFrozenResultAdapter, getRelease, resolveModule } from "@/lib/engine/versions";
import type {
  ProvenanceStatus,
  ReplayDiffEntry,
  RunStore,
  StoredRun,
} from "./service";

export type ReplayResult = "not_requested" | "identical" | "drifted" | "unavailable";

export interface RunHashes {
  request: string;
  input: string;
  output: string | null;
  config: string;
  snapshots: string;
  provenance: string;
  executionManifest: string;
}

export interface RunListItem {
  id: string;
  userId: string;
  modelId: string;
  modelName: string;
  modelVersion: string;
  status: "succeeded" | "failed";
  createdAt: string;
  resultDisplaySummary: Record<string, number> | null;
  provenanceStatus: ProvenanceStatus;
  replayOfRunId: string | null;
  replayResult: ReplayResult;
}

export interface RunDetail extends RunListItem {
  versionStatus: "draft" | "active" | "retired" | "blocked";
  engineArtifactDigest: string;
  completedAt: string | null;
  submittedInput: Inputs;
  effectiveInput: Inputs;
  defaultsApplied: Inputs;
  effectiveConfig: Record<string, unknown>;
  result: ComputeResult | null;
  inputSchemaVersion: string;
  outputSchemaVersion: string | null;
  hashes: RunHashes;
  missingProvenance: string[];
  runtimeManifest: Record<string, unknown>;
  replayDiff: ReplayDiffEntry[];
  replayUnavailableReason: string | null;
  errorCode: string | null;
  errorStage: string | null;
  safeErrorMessage: string | null;
  /**
   * WP-12 持久化、WP-13 修复映射的 skill 审计元数据。
   * 迁移前的旧 run 保持 null / "model" / [] 等安全默认值。
   */
  skillId: string | null;
  runtimeKind: "model" | "workflow";
  parentRunId: string | null;
  context: Record<string, unknown> | null;
  versionTuple: Record<string, unknown> | null;
  checks: unknown[];
  warnings: unknown[];
  sourceReferences: unknown[];
  workflowRevision: number | null;
  /** WP-2E Buffett 工作流 handoff 派生列（migration 0016）；旧 run 为 null。 */
  parentWorkflowRunId?: string | null;
  workflowChildRunId?: string | null;
}

export type HistoryErrorCode =
  | "RUN_NOT_FOUND"
  | "RUN_NOT_REPLAYABLE"
  | "ARTIFACT_UNAVAILABLE"
  | "EVIDENCE_HASH_MISMATCH"
  | "IDEMPOTENCY_CONFLICT"
  | "REPLAY_COMMIT_FAILED";

export class HistoryError extends Error {
  constructor(
    public readonly code: HistoryErrorCode,
    public readonly httpStatus: 404 | 409 | 500 | 503,
    message: string,
    public readonly retriable: boolean,
    public readonly runId?: string,
  ) {
    super(message);
    this.name = "HistoryError";
  }
}

function pointerToken(token: string): string {
  return token.replaceAll("~", "~0").replaceAll("/", "~1");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Exact structural diff. Values are diagnostic evidence; equality never uses tolerance. */
export function diffJson(saved: unknown, replayed: unknown, path = ""): ReplayDiffEntry[] {
  if (Object.is(saved, replayed)) return [];
  if (Array.isArray(saved) && Array.isArray(replayed)) {
    const out: ReplayDiffEntry[] = [];
    for (let i = 0; i < Math.max(saved.length, replayed.length); i += 1) {
      out.push(...diffJson(saved[i], replayed[i], `${path}/${i}`));
    }
    return out;
  }
  if (isObject(saved) && isObject(replayed)) {
    const out: ReplayDiffEntry[] = [];
    const keys = [...new Set([...Object.keys(saved), ...Object.keys(replayed)])].sort();
    for (const key of keys) {
      out.push(...diffJson(saved[key], replayed[key], `${path}/${pointerToken(key)}`));
    }
    return out;
  }
  return [{ path: path || "/", saved, replayed }];
}

async function verifySavedEnvelope(run: RunDetail): Promise<void> {
  const [input, output, config, snapshots, provenance] = await Promise.all([
    canonicalDigest(run.effectiveInput),
    run.result ? canonicalDigest(run.result) : Promise.resolve(null),
    canonicalDigest(run.effectiveConfig),
    canonicalDigest([]),
    canonicalDigest({ defaultsApplied: run.defaultsApplied, status: run.provenanceStatus }),
  ]);
  if (
    input !== run.hashes.input || output !== run.hashes.output || config !== run.hashes.config ||
    snapshots !== run.hashes.snapshots || provenance !== run.hashes.provenance
  ) {
    throw new HistoryError(
      "EVIDENCE_HASH_MISMATCH", 409,
      "保存的运行证据哈希不一致，已拒绝重放", false,
    );
  }
}

function replayRuntime(run: RunDetail): Record<string, unknown> {
  return {
    applicationCommitSha: process.env.VERCEL_GIT_COMMIT_SHA ?? run.runtimeManifest.applicationCommitSha ?? "unknown",
    deploymentReference: process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_URL ?? "local",
    engineArtifactDigest: run.engineArtifactDigest,
    releaseSourceCommitSha: run.runtimeManifest.releaseSourceCommitSha ?? "unknown",
    runtime: "edge-v8",
    sharedEngineDigest: run.runtimeManifest.sharedEngineDigest ?? "unknown",
    replayMode: "offline-no-snapshots",
  };
}

function storedResult(row: StoredRun, replayResult: Exclude<ReplayResult, "not_requested" | "unavailable">, diff: ReplayDiffEntry[]) {
  return {
    runId: row.id,
    modelId: row.modelId,
    modelVersion: row.modelVersion,
    createdAt: row.createdAt,
    result: row.result!,
    provenanceStatus: row.provenanceStatus,
    replayResult,
    diff,
  };
}

export async function replayRun(input: {
  original: RunDetail;
  userId: string;
  idempotencyKey: string;
  correlationId: string;
  store: RunStore;
}) {
  const { original, userId, idempotencyKey, correlationId, store } = input;
  if (!/^[A-Za-z0-9._:\-]{8,128}$/.test(idempotencyKey)) {
    throw new HistoryError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey 无效", false);
  }
  if (original.userId !== userId) {
    throw new HistoryError("RUN_NOT_FOUND", 404, "运行记录不存在", false);
  }
  if (original.status !== "succeeded" || !original.result || !original.hashes.output) {
    throw new HistoryError("RUN_NOT_REPLAYABLE", 409, "该运行记录不可重放", false);
  }
  await verifySavedEnvelope(original);

  const release = getRelease(original.modelId, original.modelVersion);
  const resolution = resolveModule(original.modelId, original.modelVersion);
  const unavailable = original.versionStatus === "blocked"
    ? "artifact_blocked"
    : !release || resolution.status === "unavailable"
      ? "artifact_missing"
      : null;
  const requestHash = await canonicalDigest({
    inputHash: original.hashes.input,
    modelId: original.modelId,
    replayOfRunId: original.id,
    version: original.modelVersion,
  });
  const prior = await store.findByIdempotency(userId, original.modelId, idempotencyKey);
  if (prior) {
    if (prior.requestHash !== requestHash) {
      throw new HistoryError("IDEMPOTENCY_CONFLICT", 409, "idempotencyKey 已用于不同请求", false);
    }
    if (
      prior.status === "succeeded" && prior.result &&
      (prior.replayResult === "identical" || prior.replayResult === "drifted")
    ) return storedResult(prior, prior.replayResult, prior.replayDiff);
    throw new HistoryError(
      "ARTIFACT_UNAVAILABLE", 409,
      prior.safeErrorMessage ?? prior.replayUnavailableReason ?? "模型制品不可用", false, prior.id,
    );
  }

  const runtimeManifest = replayRuntime(original);
  if (unavailable) {
    const executionManifestHash = await canonicalDigest({
      ...runtimeManifest,
      configHash: original.hashes.config,
      inputHash: original.hashes.input,
      outputHash: null,
      snapshotSetHash: original.hashes.snapshots,
      status: "failed",
    });
    let failed: StoredRun;
    try {
      failed = await store.record({
        userId, modelId: original.modelId, expectedVersion: original.modelVersion,
        idempotencyKey, status: "failed", submittedInput: original.submittedInput,
        effectiveInput: original.effectiveInput, defaultsApplied: original.defaultsApplied,
        effectiveConfig: original.effectiveConfig, requestHash, inputHash: original.hashes.input,
        outputHash: null, configHash: original.hashes.config,
        snapshotSetHash: original.hashes.snapshots, provenanceHash: original.hashes.provenance,
        executionManifestHash, result: null, resultDisplaySummary: null,
        inputSchemaVersion: original.inputSchemaVersion, outputSchemaVersion: null,
        runtimeManifest, replayOfRunId: original.id, replayResult: "unavailable",
        replayDiff: [], replayUnavailableReason: unavailable,
        provenanceStatus: original.provenanceStatus, errorCode: "ARTIFACT_UNAVAILABLE",
        errorStage: "preflight", safeErrorMessage: "模型制品不可用", correlationId,
      });
    } catch {
      throw new HistoryError("REPLAY_COMMIT_FAILED", 503, "重放记录提交失败", true);
    }
    throw new HistoryError("ARTIFACT_UNAVAILABLE", 409, "模型制品不可用", false, failed.id);
  }

  const model = getModel(original.modelId);
  if (!model) {
    throw new HistoryError("ARTIFACT_UNAVAILABLE", 409, "模型制品不可用", false);
  }
  // Fix-1（复审修复）：replay 按存储版本路由。active 版本 → live 引擎直算；
  // 冻结版本 → 冻结重放器：blth-dcf@1.0.0 为 live 计算 + legacy 形状投影，
  // valuation-model-core@0.9.0 为自包含冻结快照逐位重算（0.10.0 活引擎的结果
  // 形状/数值均不同，绝不冒充旧版本）。两种路径都比对 outputHash。
  const frozenAdapter =
    resolution.status === "frozen"
      ? getFrozenResultAdapter(original.modelId, original.modelVersion)
      : undefined;
  if (resolution.status === "live" && model.version !== original.modelVersion) {
    throw new HistoryError("ARTIFACT_UNAVAILABLE", 409, "模型制品不可用", false);
  }
  if (resolution.status === "frozen" && !frozenAdapter) {
    throw new HistoryError("ARTIFACT_UNAVAILABLE", 409, "模型制品不可用", false);
  }

  let result: ComputeResult;
  try {
    // The registry engines are pure and receive only the retained effective input.
    // No URL, provider, client or fetch capability is passed into this boundary.
    result = frozenAdapter
      ? frozenAdapter(original.effectiveInput, (i) => model.compute(i))
      : model.compute(original.effectiveInput);
  } catch {
    throw new HistoryError("RUN_NOT_REPLAYABLE", 500, "重放计算失败", false);
  }
  const outputHash = await canonicalDigest(result);
  const replayResult = outputHash === original.hashes.output ? "identical" : "drifted";
  const diff = replayResult === "identical" ? [] : diffJson(original.result, result);
  const executionManifestHash = await canonicalDigest({
    ...runtimeManifest,
    configHash: original.hashes.config,
    inputHash: original.hashes.input,
    outputHash,
    snapshotSetHash: original.hashes.snapshots,
    status: "succeeded",
  });
  let committed: StoredRun;
  try {
    committed = await store.record({
      userId, modelId: original.modelId, expectedVersion: original.modelVersion,
      idempotencyKey, status: "succeeded", submittedInput: original.submittedInput,
      effectiveInput: original.effectiveInput, defaultsApplied: original.defaultsApplied,
      effectiveConfig: original.effectiveConfig, requestHash, inputHash: original.hashes.input,
      outputHash, configHash: original.hashes.config,
      snapshotSetHash: original.hashes.snapshots, provenanceHash: original.hashes.provenance,
      executionManifestHash, result, resultDisplaySummary: result.outputs,
      inputSchemaVersion: original.inputSchemaVersion,
      outputSchemaVersion: original.outputSchemaVersion,
      runtimeManifest, replayOfRunId: original.id, replayResult, replayDiff: diff,
      replayUnavailableReason: null, provenanceStatus: original.provenanceStatus,
      errorCode: null, errorStage: null, safeErrorMessage: null, correlationId,
    });
  } catch {
    throw new HistoryError("REPLAY_COMMIT_FAILED", 503, "重放记录提交失败", true);
  }
  if (!committed.result) {
    throw new HistoryError("REPLAY_COMMIT_FAILED", 503, "重放记录提交校验失败", true);
  }
  return storedResult(committed, replayResult, diff);
}
