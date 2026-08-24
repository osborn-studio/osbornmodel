import { describe, expect, it, vi } from "vitest";
import { canonicalDigest } from "@/lib/engine/digest";
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";
import {
  HistoryError,
  diffJson,
  replayRun,
  type RunDetail,
} from "@/lib/runs/history";
import type { RunStore, StoredRun } from "@/lib/runs/service";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const RUN_ID = "20000000-0000-4000-8000-000000000001";

async function savedRun(overrides: Partial<RunDetail> = {}): Promise<RunDetail> {
  const model = getModel("income-hold")!;
  const release = getActiveRelease(model.id)!;
  const effectiveInput = Object.fromEntries(model.inputs.map((field) => [field.key, field.default]));
  const result = model.compute(effectiveInput);
  const defaultsApplied = { ...effectiveInput };
  const effectiveConfig = {
    canonicalization: "jcs-v8-v1",
    currency: model.currency,
    featureFlags: [],
    roundingPolicy: "native-model",
  };
  return {
    id: RUN_ID,
    userId: USER_ID,
    modelId: model.id,
    modelName: model.name,
    modelVersion: model.version!,
    versionStatus: "active",
    engineArtifactDigest: release.engineArtifactDigest,
    status: "succeeded",
    createdAt: "2026-08-02T00:00:00.000Z",
    completedAt: "2026-08-02T00:00:01.000Z",
    submittedInput: {},
    effectiveInput,
    defaultsApplied,
    effectiveConfig,
    result,
    resultDisplaySummary: result.outputs,
    inputSchemaVersion: "1.0.0",
    outputSchemaVersion: "1.0.0",
    hashes: {
      request: await canonicalDigest({ dataSnapshots: [], inputs: {}, modelId: model.id }),
      input: await canonicalDigest(effectiveInput),
      output: await canonicalDigest(result),
      config: await canonicalDigest(effectiveConfig),
      snapshots: await canonicalDigest([]),
      provenance: await canonicalDigest({ defaultsApplied, status: "not_applicable" }),
      executionManifest: "sha256:" + "b".repeat(64),
    },
    provenanceStatus: "not_applicable",
    missingProvenance: [],
    runtimeManifest: {
      engineArtifactDigest: release.engineArtifactDigest,
      sharedEngineDigest: release.sharedEngineDigest,
      releaseSourceCommitSha: release.sourceCommitSha,
      applicationCommitSha: release.sourceCommitSha,
      deploymentReference: "test",
      runtime: "edge-v8",
    },
    replayOfRunId: null,
    replayResult: "not_requested",
    replayDiff: [],
    replayUnavailableReason: null,
    errorCode: null,
    errorStage: null,
    safeErrorMessage: null,
    skillId: null,
    runtimeKind: "model",
    parentRunId: null,
    context: null,
    versionTuple: null,
    checks: [],
    warnings: [],
    sourceReferences: [],
    workflowRevision: null,
    ...overrides,
  };
}

function writer(): RunStore {
  return {
    findByIdempotency: vi.fn(async () => null),
    probeActiveVersion: vi.fn(async () => "0.9.0"),
    record: vi.fn(async (row): Promise<StoredRun> => ({
      id: "30000000-0000-4000-8000-000000000001",
      modelId: row.modelId,
      modelVersion: row.expectedVersion,
      status: row.status,
      requestHash: row.requestHash,
      createdAt: "2026-08-02T00:01:00.000Z",
      result: row.result,
      provenanceStatus: row.provenanceStatus,
      replayResult: row.replayResult,
      replayDiff: row.replayDiff ?? [],
      replayUnavailableReason: row.replayUnavailableReason ?? null,
      errorCode: row.errorCode,
      safeErrorMessage: row.safeErrorMessage,
    })),
  };
}

describe("run history replay", () => {
  it("replays the exact saved version without outbound network and records identical", async () => {
    const run = await savedRun();
    const store = writer();
    const originalFetch = globalThis.fetch;
    const forbidden = vi.fn(async () => { throw new Error("network forbidden"); });
    globalThis.fetch = forbidden as typeof fetch;
    try {
      const out = await replayRun({
        original: run, userId: USER_ID, idempotencyKey: "replay:acceptance-0001",
        correlationId: "corr-replay", store,
      });
      expect(out.replayResult).toBe("identical");
      expect(out.diff).toEqual([]);
      expect(forbidden).not.toHaveBeenCalled();
      expect(store.record).toHaveBeenCalledWith(expect.objectContaining({
        expectedVersion: run.modelVersion,
        replayOfRunId: run.id,
        replayResult: "identical",
        replayDiff: [],
      }));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("reports a canonical output mutation as drifted with JSON Pointer paths", async () => {
    const original = await savedRun();
    original.result = { ...original.result!, outputs: { ...original.result!.outputs, levered_irr: -123 } };
    original.hashes.output = await canonicalDigest(original.result);
    const store = writer();
    const out = await replayRun({
      original, userId: USER_ID, idempotencyKey: "replay:acceptance-0002",
      correlationId: "corr-drift", store,
    });
    expect(out.replayResult).toBe("drifted");
    expect(out.diff).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "/outputs/levered_irr" }),
    ]));
    expect(store.record).toHaveBeenCalledWith(expect.objectContaining({ replayResult: "drifted" }));
  });

  it("returns the stored drift outcome on an idempotent replay retry", async () => {
    const original = await savedRun();
    const prior: StoredRun = {
      id: "30000000-0000-4000-8000-000000000009",
      modelId: original.modelId,
      modelVersion: original.modelVersion,
      status: "succeeded",
      requestHash: await canonicalDigest({
        inputHash: original.hashes.input,
        modelId: original.modelId,
        replayOfRunId: original.id,
        version: original.modelVersion,
      }),
      createdAt: "2026-08-02T00:01:00.000Z",
      result: original.result,
      provenanceStatus: original.provenanceStatus,
      replayResult: "drifted",
      replayDiff: [{ path: "/outputs/levered_irr", saved: 0.2, replayed: 0.21 }],
      replayUnavailableReason: null,
      errorCode: null,
      safeErrorMessage: null,
    };
    const store = writer();
    store.findByIdempotency = vi.fn(async () => prior);
    const out = await replayRun({
      original, userId: USER_ID, idempotencyKey: "replay:acceptance-0009",
      correlationId: "corr-retry", store,
    });
    expect(out).toMatchObject({ replayResult: "drifted", diff: prior.replayDiff });
    expect(store.record).not.toHaveBeenCalled();
  });

  it("fails closed when the artifact is blocked and never falls to the active engine", async () => {
    const store = writer();
    await expect(replayRun({
      original: await savedRun({ versionStatus: "blocked" }), userId: USER_ID,
      idempotencyKey: "replay:acceptance-0003", correlationId: "corr-blocked", store,
    })).rejects.toMatchObject({ code: "ARTIFACT_UNAVAILABLE", httpStatus: 409, retriable: false });
    expect(store.record).toHaveBeenCalledWith(expect.objectContaining({
      status: "failed", replayResult: "unavailable", replayUnavailableReason: "artifact_blocked",
    }));
  });

  it("rejects tampered saved inputs before executing", async () => {
    const store = writer();
    const original = await savedRun();
    original.effectiveInput = { ...original.effectiveInput, rent_psm_month: 999999 };
    await expect(replayRun({
      original, userId: USER_ID, idempotencyKey: "replay:acceptance-0004",
      correlationId: "corr-tampered", store,
    })).rejects.toMatchObject({ code: "EVIDENCE_HASH_MISMATCH", httpStatus: 409 });
    expect(store.record).not.toHaveBeenCalled();
  });
});

describe("JSON Pointer drift", () => {
  it("escapes pointer tokens and distinguishes additions/removals", () => {
    expect(diffJson({ "a/b": { "~x": 1 }, old: true }, { "a/b": { "~x": 2 }, added: true }))
      .toEqual([
        { path: "/a~1b/~0x", saved: 1, replayed: 2 },
        { path: "/added", saved: undefined, replayed: true },
        { path: "/old", saved: true, replayed: undefined },
      ]);
  });

  it("uses a stable typed error contract", () => {
    const error = new HistoryError("RUN_NOT_FOUND", 404, "运行记录不存在", false);
    expect(error).toMatchObject({ code: "RUN_NOT_FOUND", httpStatus: 404, retriable: false });
  });
});
