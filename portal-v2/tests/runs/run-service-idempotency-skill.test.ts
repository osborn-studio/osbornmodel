// WP-13 integration-risk fix: semantically relevant skill execution metadata
// must participate in the canonical idempotency requestHash so one
// idempotencyKey can never alias two materially different skill requests,
// while legacy (metadata-free) requests keep the exact pre-existing hash.

import { describe, expect, it, vi } from "vitest";
import { canonicalDigest } from "@/lib/engine/digest";
import { getModel } from "@/lib/engine/registry";
import {
  executeDurableRun,
  prepareRun,
  RunServiceError,
  type RecordRunInput,
  type RunStore,
  type SkillRunMetadata,
  type StoredRun,
} from "@/lib/runs/service";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const PARENT_RUN_ID = "20000000-0000-4000-8000-000000000042";

function stored(overrides: Partial<StoredRun> = {}): StoredRun {
  return {
    id: "20000000-0000-4000-8000-000000000001",
    modelId: "blth-dcf",
    modelVersion: "1.1.0",
    status: "succeeded",
    requestHash: "sha256:" + "a".repeat(64),
    createdAt: "2026-08-20T00:00:00.000Z",
    result: { outputs: { per_share: 57.21 }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] },
    provenanceStatus: "not_applicable",
    replayResult: "not_requested",
    replayDiff: [],
    replayUnavailableReason: null,
    errorCode: null,
    safeErrorMessage: null,
    ...overrides,
  };
}

function store(prior: StoredRun | null = null) {
  return {
    findByIdempotency: vi.fn(async () => prior),
    probeActiveVersion: vi.fn(async () => "1.1.0"),
    record: vi.fn(async (row: RecordRunInput) =>
      stored({ requestHash: row.requestHash, result: row.result, status: row.status })),
  } as unknown as RunStore & { record: ReturnType<typeof vi.fn> };
}

const BLTH_SKILL: SkillRunMetadata = {
  skillId: "equity.blth-dcf",
  runtimeKind: "model",
  context: { entityId: "blth", currency: "CNY", valuationDate: "2026-08-20" },
  versionTuple: { skillVersion: "0.1.0", engineVersion: "1.0.0" },
};

async function legacyRequestHash(modelId: string, submittedInput: Record<string, unknown>) {
  // Byte-for-byte the pre-WP-13 requestHash payload.
  return canonicalDigest({ dataSnapshots: [], inputs: submittedInput, modelId });
}

describe("prepareRun idempotency hashing (WP-13 risk fix)", () => {
  it("keeps legacy (skill-free) requests byte-stable", async () => {
    const model = getModel("blth-dcf")!;
    const prepared = await prepareRun({ model, rawInputs: {}, idempotencyKey: "legacy-hash-0001" });
    expect(prepared.requestHash).toBe(await legacyRequestHash(model.id, prepared.submittedInput));
  });

  it("changes the hash when skill metadata is present", async () => {
    const model = getModel("blth-dcf")!;
    const legacy = await prepareRun({ model, rawInputs: {}, idempotencyKey: "legacy-hash-0002" });
    const skilled = await prepareRun({
      model, rawInputs: {}, idempotencyKey: "legacy-hash-0002", skill: BLTH_SKILL,
    });
    expect(skilled.requestHash).not.toBe(legacy.requestHash);
  });

  it("is stable across identical skill metadata and key order", async () => {
    const model = getModel("blth-dcf")!;
    const a = await prepareRun({ model, rawInputs: {}, idempotencyKey: "stable-hash-0001", skill: BLTH_SKILL });
    const b = await prepareRun({
      model, rawInputs: {}, idempotencyKey: "stable-hash-0002",
      skill: {
        versionTuple: { engineVersion: "1.0.0", skillVersion: "0.1.0" },
        context: { valuationDate: "2026-08-20", entityId: "blth", currency: "CNY" },
        runtimeKind: "model",
        skillId: "equity.blth-dcf",
      },
    });
    expect(a.requestHash).toBe(b.requestHash);
  });

  const variants: Array<[string, SkillRunMetadata]> = [
    ["skillId", { ...BLTH_SKILL, skillId: "equity.cxmt-double-band" }],
    ["runtimeKind", { ...BLTH_SKILL, runtimeKind: "workflow" }],
    ["parentRunId", { ...BLTH_SKILL, parentRunId: PARENT_RUN_ID }],
    ["context", { ...BLTH_SKILL, context: { entityId: "cxmt", currency: "CNY" } }],
    ["versionTuple", { ...BLTH_SKILL, versionTuple: { skillVersion: "0.2.0", engineVersion: "1.0.0" } }],
  ];
  it.each(variants)("distinguishes requests that differ only in %s", async (_field, variant) => {
    const model = getModel("blth-dcf")!;
    const a = await prepareRun({ model, rawInputs: {}, idempotencyKey: "variant-hash-0001", skill: BLTH_SKILL });
    const b = await prepareRun({ model, rawInputs: {}, idempotencyKey: "variant-hash-0002", skill: variant });
    expect(a.requestHash).not.toBe(b.requestHash);
  });
});

describe("executeDurableRun idempotency aliasing (WP-13 risk fix)", () => {
  it("rejects the same key reused for a different skillId with 409, never deduplicating", async () => {
    const model = getModel("blth-dcf")!;
    const priorHash = await (await prepareRun({
      model, rawInputs: {}, idempotencyKey: "alias-guard-0001", skill: BLTH_SKILL,
    })).requestHash;
    const s = store(stored({ requestHash: priorHash, skillId: "equity.blth-dcf" }));
    await expect(executeDurableRun({
      model, rawInputs: {}, userId: USER_ID,
      idempotencyKey: "alias-guard-0001", correlationId: "corr-alias-1", store: s,
      skill: { ...BLTH_SKILL, skillId: "equity.cxmt-double-band" },
    })).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT", httpStatus: 409, stage: "preflight",
    });
    expect(s.record).not.toHaveBeenCalled();
  });

  it("rejects the same key when one request is legacy and the other skill-tagged", async () => {
    const model = getModel("blth-dcf")!;
    const legacyHash = await legacyRequestHash(model.id, {});
    const s = store(stored({ requestHash: legacyHash }));
    await expect(executeDurableRun({
      model, rawInputs: {}, userId: USER_ID,
      idempotencyKey: "legacy-alias-0001", correlationId: "corr-alias-2", store: s,
      skill: BLTH_SKILL,
    })).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", httpStatus: 409 });
  });

  it("still deduplicates an identical skill request", async () => {
    const model = getModel("blth-dcf")!;
    const priorHash = await (await prepareRun({
      model, rawInputs: {}, idempotencyKey: "dedupe-skill-0001", skill: BLTH_SKILL,
    })).requestHash;
    const s = store(stored({
      requestHash: priorHash,
      skillId: "equity.blth-dcf",
      runtimeKind: "model",
    }));
    const out = await executeDurableRun({
      model, rawInputs: {}, userId: USER_ID,
      idempotencyKey: "dedupe-skill-0001", correlationId: "corr-dedupe", store: s,
      skill: BLTH_SKILL,
    });
    expect(out.deduplicated).toBe(true);
    expect(s.record).not.toHaveBeenCalled();
  });

  it("exposes the conflict as the typed RunServiceError contract", async () => {
    const model = getModel("blth-dcf")!;
    const s = store(stored()); // arbitrary foreign requestHash
    const error = await executeDurableRun({
      model, rawInputs: {}, userId: USER_ID,
      idempotencyKey: "typed-error-0001", correlationId: "corr-typed", store: s,
      skill: BLTH_SKILL,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RunServiceError);
    expect((error as RunServiceError).retriable).toBe(false);
  });
});
