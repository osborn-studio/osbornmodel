import { beforeEach, expect, it } from "vitest";
import type { RecordRunInput, RunStore, StoredRun } from "../../../lib/runs/service";
import type { RunDetail } from "../../../lib/runs/history";
import { executeCalculation, savedCalculation, normalizeCalculation } from "../../../lib/finance-lab-v2/server/runtime";
import { calculationDescriptors, KERNEL_DIGEST, sampleIdFor } from "../../../lib/finance-lab-v2/server/contract";
import { exportCalculation } from "../../../lib/finance-lab-v2/server/export";
const owner = "11111111-1111-4111-8111-111111111111";
const skillId = "equity.dcf-workbook";
let records: RecordRunInput[], rows: Map<string, RunDetail>, store: RunStore;
beforeEach(() => {
  records = []; rows = new Map();
  store = {
    async probeActiveVersion() { return "2.0.0"; },
    async findByIdempotency(user, model, key) { const index = records.findIndex(r => r.userId === user && r.modelId === model && r.idempotencyKey === key); return index < 0 ? null : [...rows.values()][index] as unknown as StoredRun; },
    async record(record) {
      records.push(record); const id = crypto.randomUUID();
      const row: RunDetail = {
        id, userId: record.userId, modelId: record.modelId, modelName: record.modelId, modelVersion: "2.0.0", versionStatus: "active", engineArtifactDigest: KERNEL_DIGEST,
        status: record.status, createdAt: "2026-09-06T00:00:00Z", completedAt: "2026-09-06T00:00:00Z",
        submittedInput: record.submittedInput, effectiveInput: record.effectiveInput, defaultsApplied: record.defaultsApplied, effectiveConfig: record.effectiveConfig,
        inputSchemaVersion: record.inputSchemaVersion, outputSchemaVersion: record.outputSchemaVersion, result: record.result, resultDisplaySummary: record.resultDisplaySummary,
        hashes: { input: record.inputHash, output: record.outputHash, request: record.requestHash, config: record.configHash, provenance: record.provenanceHash, snapshots: record.snapshotSetHash, executionManifest: record.executionManifestHash },
        provenanceStatus: record.provenanceStatus, missingProvenance: [], runtimeManifest: record.runtimeManifest, replayOfRunId: record.replayOfRunId, replayResult: record.replayResult, replayDiff: [], replayUnavailableReason: null,
        errorCode: null, errorStage: null, safeErrorMessage: null, skillId: record.skillId ?? null, runtimeKind: "model", parentRunId: null, context: record.context ?? null, versionTuple: record.versionTuple ?? null, checks: record.checks ?? [], warnings: record.warnings ?? [], sourceReferences: record.sourceReferences ?? [], workflowRevision: null,
      };
      rows.set(id, row); return { ...row, requestHash: record.requestHash } as StoredRun;
    },
  };
});
async function runSample(key = "sample-key-0001") {
  const normalized = await normalizeCalculation(skillId, { action: "sample", idempotencyKey: key });
  const stored = await executeCalculation({ userId: owner, skillId, ...normalized, idempotencyKey: key, store });
  return rows.get(stored.id)!;
}
it("retains a versioned namespaced sample with exact calculation and owner binding", async () => {
  const row = await runSample(); const saved = await savedCalculation(row, owner, skillId);
  expect(saved.output.summary.perShare).toBeCloseTo(90, 9);
  expect(saved.meta.mode).toBe("sample");
  expect(row.runtimeManifest.financeTrial).toBeUndefined();
  expect(row.modelId).toBe("finance-lab-v2-dcf");
  expect(records[0].skillId).toBe(skillId);
});
it("idempotency returns same run, conflicting input is rejected", async () => {
  const first = await runSample();
  store.findByIdempotency = async () => ({ ...first, requestHash: first.hashes.request }) as StoredRun;
  expect((await runSample()).id).toBe(first.id);
  await expect(executeCalculation({ userId: owner, skillId, input: { ...calculationDescriptors[skillId].sample, netDebt: 200 }, mode: "sample_derived", derivedFromSampleId: sampleIdFor(skillId), idempotencyKey: "sample-key-0001", store })).rejects.toThrow("Idempotency conflict");
  expect(records).toHaveLength(1);
});
it("sample edits require explicit synthetic-derived mode", async () => {
  const input = { ...calculationDescriptors[skillId].sample, netDebt: 200 };
  await expect(normalizeCalculation(skillId, { action: "run", mode: "sample", input, idempotencyKey: "sample-edited" })).rejects.toThrow();
  const request = await normalizeCalculation(skillId, { action: "run", mode: "sample_derived", derivedFromSampleId: sampleIdFor(skillId), input, idempotencyKey: "derived-edited" });
  const run = await executeCalculation({ userId: owner, skillId, ...request, idempotencyKey: "derived-edited", store });
  const saved = await savedCalculation(rows.get(run.id)!, owner, skillId);
  expect(saved.output.summary.perShare).toBeCloseTo(80, 9); expect(saved.meta.derivedFromSampleId).toBe(sampleIdFor(skillId));
});
it("cannot relabel synthetic input as user input", async () => {
  await expect(normalizeCalculation(skillId, { action: "run", mode: "user", input: calculationDescriptors[skillId].sample, idempotencyKey: "fake-user-mode" })).rejects.toThrow();
});
it("saved reads reject cross-owner, wrong skill and tampered hashes", async () => {
  const row = await runSample();
  await expect(savedCalculation(row, "22222222-2222-4222-8222-222222222222", skillId)).rejects.toThrow("Run not found");
  await expect(savedCalculation(row, owner, "finance.macro-tracker")).rejects.toThrow("Run not found");
  const broken = structuredClone(row); broken.hashes.input = "sha256:" + "0".repeat(64);
  await expect(savedCalculation(broken, owner, skillId)).rejects.toThrow();
});
it("replay retains original input/output and rejects version drift", async () => {
  const original = await runSample(); const saved = await savedCalculation(original, owner, skillId);
  const replay = await executeCalculation({ userId: owner, skillId, input: saved.input, mode: saved.meta.mode, derivedFromSampleId: saved.meta.derivedFromSampleId, idempotencyKey: "replay-key-001", store, original });
  expect(records[1].replayOfRunId).toBe(original.id);
  expect(records[1].replayResult).toBe("identical");
  expect((await savedCalculation(rows.get(replay.id)!, owner, skillId)).output).toEqual(saved.output);
  original.modelVersion = "2.1.0";
  await expect(savedCalculation(original, owner, skillId)).rejects.toThrow();
});
it("refuses unseeded/disabled database model version before write", async () => {
  store.probeActiveVersion = async () => "1.0.0";
  await expect(runSample()).rejects.toThrow("Database version unavailable"); expect(records).toHaveLength(0);
});
it("HTML and JSON export are from retained run and escape injected source text", async () => {
  const input = structuredClone(calculationDescriptors[skillId].sample); input.sources[0].label = "<script>alert(1)</script>";
  const run = await executeCalculation({ userId: owner, skillId, input, mode: "sample_derived", derivedFromSampleId: sampleIdFor(skillId), idempotencyKey: "export-key-001", store });
  const saved = await savedCalculation(rows.get(run.id)!, owner, skillId);
  const html = exportCalculation(saved, "html");
  expect(html).toContain(run.id); expect(html).toContain("sample_derived"); expect(html).not.toContain("<script>"); expect(html).toContain("&lt;script&gt;");
  expect(JSON.parse(exportCalculation(saved, "json"))).toEqual(saved);
});
it("all five descriptors can be persisted and reopened without first-ten adapters", async () => {
  for (const id of Object.keys(calculationDescriptors) as (keyof typeof calculationDescriptors)[]) {
    const normalized = await normalizeCalculation(id, { action: "sample", idempotencyKey: `sample-${id}` });
    const row = await executeCalculation({ userId: owner, skillId: id, ...normalized, idempotencyKey: `sample-${id}`, store });
    expect((await savedCalculation(rows.get(row.id)!, owner, id)).output.skillId).toBe(id);
  }
});
it("rejects tampered mode, provenance, config, summary, replay status and hidden context", async () => {
  const original = await runSample();
  const mutations: ((row: RunDetail) => void)[] = [
    row => { (row.runtimeManifest.financeLabCalculation as Record<string, unknown>).mode = "user"; },
    row => { row.sourceReferences = []; },
    row => { row.effectiveConfig = { altered: true }; },
    row => { row.resultDisplaySummary = { perShare: 1 }; },
    row => { row.replayResult = "identical"; },
    row => { row.context = { unsupportedExternalClaim: "live" }; },
    row => { row.versionStatus = "blocked"; },
  ];
  for (const mutate of mutations) {
    const broken = structuredClone(original); mutate(broken);
    await expect(savedCalculation(broken, owner, skillId)).rejects.toThrow();
  }
});
