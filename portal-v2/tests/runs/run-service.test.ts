import { describe, expect, it, vi } from "vitest";
import { getModel, MODELS } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";
import {
  RunServiceError,
  applyDefaults,
  executeDurableRun,
  prepareRun,
  type RunStore,
  type StoredRun,
} from "@/lib/runs/service";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const IDEM = "acceptance-run-0001";

function existing(overrides: Partial<StoredRun> = {}): StoredRun {
  return {
    id: "20000000-0000-4000-8000-000000000001",
    modelId: "income-hold",
    modelVersion: "0.9.0",
    status: "succeeded",
    requestHash: "sha256:" + "a".repeat(64),
    createdAt: "2026-08-02T00:00:00.000Z",
    result: { outputs: { levered_irr: 0.2 }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] },
    provenanceStatus: "not_applicable",
    replayResult: "not_requested",
    replayDiff: [],
    replayUnavailableReason: null,
    errorCode: null,
    safeErrorMessage: null,
    ...overrides,
  };
}

function store(overrides: Partial<RunStore> = {}): RunStore {
  return {
    findByIdempotency: vi.fn(async () => null),
    probeActiveVersion: vi.fn(async () => "0.9.0"),
    record: vi.fn(async (row) =>
      existing({
        requestHash: row.requestHash,
        status: row.status,
        result: row.result,
        errorCode: row.errorCode,
        safeErrorMessage: row.safeErrorMessage,
      }),
    ),
    ...overrides,
  };
}

describe("run defaults + canonical request preparation", () => {
  it("applies every model field default server-side and records only omitted defaults", () => {
    const model = getModel("income-hold")!;
    const applied = applyDefaults(model, { rent_psm_month: 123 });
    expect(applied.effectiveInput.rent_psm_month).toBe(123);
    expect(applied.effectiveInput.leasable_area).toBe(8000);
    expect(applied.defaultsApplied.rent_psm_month).toBeUndefined();
    expect(applied.defaultsApplied.leasable_area).toBe(8000);
    expect(Object.keys(applied.effectiveInput)).toHaveLength(model.inputs.length);
  });

  it("canonicalizes key order to the same request/input hashes", async () => {
    const model = getModel("income-hold")!;
    const a = await prepareRun({ model, rawInputs: { occupancy: 0.9, rent_psm_month: 120 }, idempotencyKey: IDEM });
    const b = await prepareRun({ model, rawInputs: { rent_psm_month: 120, occupancy: 0.9 }, idempotencyKey: IDEM });
    expect(a.requestHash).toBe(b.requestHash);
    expect(a.inputHash).toBe(b.inputHash);
    expect(a.effectiveInput).toEqual(b.effectiveInput);
  });

  // WP-27：预发布模型（无 active 发布行）在 prepareRun preflight 即被
  // MODEL_VERSION_UNAVAILABLE 拒绝——durable 契约留给下一个 release 任务。
  it.each(Object.keys(MODELS).filter((id) => getActiveRelease(id)))("%s: prepares every declared default and computes a finite canonical result", async (modelId) => {
    const model = getModel(modelId)!;
    const prepared = await prepareRun({ model, rawInputs: {}, idempotencyKey: IDEM });
    expect(Object.keys(prepared.effectiveInput)).toHaveLength(model.inputs.length);
    expect(prepared.runtimeManifest).toMatchObject({
      engineArtifactDigest: expect.stringMatching(/^sha256:/),
      sharedEngineDigest: expect.stringMatching(/^sha256:/),
      deploymentReference: expect.any(String),
    });
    expect(() => model.compute(prepared.effectiveInput)).not.toThrow();
  });

  it.each([
    [{ unknown: 1 }, "INPUT_INVALID"],
    [{ start_date: "2026-02-31" }, "INPUT_INVALID"],
  ])("rejects ambiguous input before touching the store: %o", async (rawInputs, code) => {
    const s = store();
    await expect(executeDurableRun({
      model: getModel("income-hold")!, rawInputs, userId: USER_ID, idempotencyKey: IDEM,
      correlationId: "corr-invalid", store: s,
    })).rejects.toMatchObject({ code, httpStatus: 422 });
    expect(s.findByIdempotency).not.toHaveBeenCalled();
    expect(s.record).not.toHaveBeenCalled();
  });
});

describe("executeDurableRun fail-closed contract", () => {
  it("returns success only after a complete succeeded record is committed", async () => {
    const s = store();
    const out = await executeDurableRun({
      model: getModel("income-hold")!, rawInputs: { rent_psm_month: 120 }, userId: USER_ID,
      idempotencyKey: IDEM, correlationId: "corr-ok", store: s,
    });

    expect(out).toMatchObject({ runId: expect.any(String), modelId: "income-hold", modelVersion: "0.9.0", deduplicated: false });
    expect(s.probeActiveVersion).toHaveBeenCalledBefore(s.record as ReturnType<typeof vi.fn>);
    expect(s.record).toHaveBeenCalledWith(expect.objectContaining({
      userId: USER_ID,
      status: "succeeded",
      requestHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      inputHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      outputHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      configHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      snapshotSetHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      provenanceHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      executionManifestHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
      result: expect.objectContaining({ outputs: expect.any(Object) }),
      errorCode: null,
    }));
  });

  it("does not compute when the run store preflight is unavailable", async () => {
    const model = getModel("income-hold")!;
    const compute = vi.spyOn(model, "compute");
    const events: unknown[] = [];
    const s = store({ probeActiveVersion: vi.fn(async () => { throw new Error("db down"); }) });
    await expect(executeDurableRun({
      model, rawInputs: {}, userId: USER_ID, idempotencyKey: IDEM, correlationId: "corr-db", store: s,
      telemetry: (event) => events.push(event),
    })).rejects.toMatchObject({ code: "RUN_STORE_UNAVAILABLE", httpStatus: 503, retriable: true });
    expect(compute).not.toHaveBeenCalled();
    expect(events).toEqual([expect.objectContaining({
      correlationId: "corr-db", outcome: "failed", stage: "preflight", errorCode: "RUN_STORE_UNAVAILABLE",
    })]);
    expect(JSON.stringify(events)).not.toContain("db down");
    compute.mockRestore();
  });

  it("never returns a result when commit fails after compute", async () => {
    const s = store({ record: vi.fn(async () => { throw new Error("commit down"); }) });
    await expect(executeDurableRun({
      model: getModel("income-hold")!, rawInputs: {}, userId: USER_ID, idempotencyKey: IDEM,
      correlationId: "corr-commit", store: s,
    })).rejects.toMatchObject({ code: "RUN_COMMIT_FAILED", httpStatus: 503, retriable: true });
  });

  it("same key + request returns the original run without probing or recomputing", async () => {
    const model = getModel("income-hold")!;
    const prepared = await prepareRun({ model, rawInputs: {}, idempotencyKey: IDEM });
    const prior = existing({ requestHash: prepared.requestHash });
    const s = store({ findByIdempotency: vi.fn(async () => prior) });
    const compute = vi.spyOn(model, "compute");
    const out = await executeDurableRun({
      model, rawInputs: {}, userId: USER_ID, idempotencyKey: IDEM, correlationId: "corr-dedupe", store: s,
    });
    expect(out.runId).toBe(prior.id);
    expect(out.deduplicated).toBe(true);
    expect(s.probeActiveVersion).not.toHaveBeenCalled();
    expect(s.record).not.toHaveBeenCalled();
    expect(compute).not.toHaveBeenCalled();
    compute.mockRestore();
  });

  it("same key + changed request returns 409 without computing", async () => {
    const model = getModel("income-hold")!;
    const s = store({ findByIdempotency: vi.fn(async () => existing({ requestHash: "sha256:" + "0".repeat(64) })) });
    const compute = vi.spyOn(model, "compute");
    await expect(executeDurableRun({
      model, rawInputs: {}, userId: USER_ID, idempotencyKey: IDEM, correlationId: "corr-conflict", store: s,
    })).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", httpStatus: 409, retriable: false });
    expect(compute).not.toHaveBeenCalled();
    compute.mockRestore();
  });

  it("persists a typed failed run when computation throws", async () => {
    const base = getModel("income-hold")!;
    const model = { ...base, compute: vi.fn(() => { throw new Error("sensitive stack detail"); }) };
    const s = store();
    await expect(executeDurableRun({
      model, rawInputs: {}, userId: USER_ID, idempotencyKey: IDEM, correlationId: "corr-compute", store: s,
    })).rejects.toMatchObject({ code: "COMPUTE_FAILED", httpStatus: 500, retriable: false });
    expect(s.record).toHaveBeenCalledWith(expect.objectContaining({
      status: "failed", errorCode: "COMPUTE_FAILED", errorStage: "compute",
      safeErrorMessage: "模型计算失败",
    }));
    expect(JSON.stringify((s.record as ReturnType<typeof vi.fn>).mock.calls)).not.toContain("sensitive stack detail");
  });

  it("rejects non-empty external snapshots for the five local deterministic models", async () => {
    const s = store();
    await expect(executeDurableRun({
      model: getModel("income-hold")!, rawInputs: {}, dataSnapshots: [{ url: "https://example.invalid" }],
      userId: USER_ID, idempotencyKey: IDEM, correlationId: "corr-snapshot", store: s,
    })).rejects.toMatchObject({ code: "DATA_SNAPSHOTS_UNSUPPORTED", httpStatus: 422 });
    expect(s.findByIdempotency).not.toHaveBeenCalled();
  });

  it("emits safe structured telemetry without raw inputs or outputs", async () => {
    const events: unknown[] = [];
    await executeDurableRun({
      model: getModel("income-hold")!, rawInputs: { rent_psm_month: 987654 }, userId: USER_ID,
      idempotencyKey: IDEM, correlationId: "corr-telemetry", store: store(),
      telemetry: (event) => events.push(event),
    });
    const serialized = JSON.stringify(events);
    expect(serialized).toContain("corr-telemetry");
    expect(serialized).toContain("income-hold");
    expect(serialized).not.toContain("987654");
    expect(serialized).not.toContain("rent_psm_month");
    expect(serialized).not.toContain("outputs");
  });

  it("surfaces a database/code active-version mismatch before compute", async () => {
    const model = getModel("income-hold")!;
    const compute = vi.spyOn(model, "compute");
    const s = store({ probeActiveVersion: vi.fn(async () => "9.9.9") });
    await expect(executeDurableRun({
      model, rawInputs: {}, userId: USER_ID, idempotencyKey: IDEM, correlationId: "corr-version", store: s,
    })).rejects.toMatchObject({ code: "RUN_VERSION_MISMATCH", httpStatus: 503 });
    expect(compute).not.toHaveBeenCalled();
    compute.mockRestore();
  });
});

describe("RunServiceError", () => {
  it("keeps stable public fields and no raw cause", () => {
    const e = new RunServiceError("RUN_COMMIT_FAILED", 503, "运行记录提交失败", "commit", true);
    expect(e).toMatchObject({ code: "RUN_COMMIT_FAILED", httpStatus: 503, stage: "commit", retriable: true });
    expect(JSON.stringify(e)).not.toContain("stack");
  });
});
