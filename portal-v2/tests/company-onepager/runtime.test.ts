import { expect, it, vi } from "vitest";
import { executeOnePager, savedOnePager, validateReferences, kernelDigest } from "@/lib/finance-kernels/company-onepager/runtime";
import { sampleInput } from "@/lib/finance-kernels/company-onepager";
import { canonicalDigest } from "@/lib/engine/digest";
import { memoryStore } from "./store-fixture";
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
it("saves immutable baseline, retries idempotently and replays identical retained output", async () => {
  const m = memoryStore(), args = { userId: A, input: sampleInput, mode: "sample" as const, idempotencyKey: "sample-key", store: m.store };
  const r = await executeOnePager(args); expect((await executeOnePager(args)).id).toBe(r.id);
  const original = m.details.get(r.id)!; const before = JSON.stringify(original);
  const replay = await executeOnePager({ ...args, original, idempotencyKey: "replay-key" });
  expect(m.details.get(replay.id)!.replayResult).toBe("identical"); expect(JSON.stringify(original)).toBe(before);
  await expect(executeOnePager({ ...args, mode: "upload" })).rejects.toMatchObject({ status: 409 });
  await expect(savedOnePager(original, B)).rejects.toMatchObject({ status: 404 });
  expect((await savedOnePager(original, A)).output.html).toContain("120");
});
it("failed persistence or unavailable DB version never returns an exportable result", async () => {
  const m = memoryStore(); m.store.record = vi.fn().mockRejectedValue(Error("database down"));
  const args = { userId: A, input: sampleInput, mode: "upload" as const, idempotencyKey: "failure-key", store: m.store };
  await expect(executeOnePager(args)).rejects.toMatchObject({ status: 503 }); expect(m.details.size).toBe(0);
  m.store.probeActiveVersion = async () => "wrong";
  await expect(executeOnePager(args)).rejects.toMatchObject({ status: 503 });
});
it("rejects artifact/version, input/output hash corruption on read and export", async () => {
  const m = memoryStore(); const r = await executeOnePager({ userId: A, input: sampleInput, mode: "sample", idempotencyKey: "digest-key", store: m.store });
  const original = m.details.get(r.id)!;
  for (const patch of [{ engineArtifactDigest: kernelDigest + "x" }, { modelVersion: "2.0.0" }, { inputSchemaVersion: "2.0.0" }, { versionStatus: "blocked" }, { hashes: { ...original.hashes, input: "bad" } }, { hashes: { ...original.hashes, output: "bad" } }]) {
    await expect(savedOnePager({ ...original, ...patch } as typeof original, A)).rejects.toMatchObject({ status: 409 });
  }
});
it("validates owner-scoped original run, input/output hashes and exact scalar path/value", async () => {
  const m = memoryStore(); const r = await executeOnePager({ userId: A, input: sampleInput, mode: "sample", idempotencyKey: "refer-key", store: m.store });
  const original = m.details.get(r.id)!;
  // Representative retained Model output with normal effective-input hashing.
  original.modelId = "blth-dcf"; original.effectiveInput = { revenue: 120 }; original.hashes.input = await canonicalDigest(original.effectiveInput);
  const input = structuredClone(sampleInput);
  input.key_metrics[0].observation.value = 2;
  input.key_metrics[0].observation.reference = { runId: r.id, path: "/outputs/metrics", outputHash: original.hashes.output! };
  await expect(validateReferences(input, A, async () => original)).resolves.toBeUndefined();
  await expect(validateReferences(input, B, async () => original)).rejects.toMatchObject({ status: 404 });
  await expect(validateReferences(input, A, async () => null)).rejects.toMatchObject({ status: 404 });
  input.key_metrics[0].observation.value = 3;
  await expect(validateReferences(input, A, async () => original)).rejects.toMatchObject({ status: 422 });
  input.key_metrics[0].observation.value = 2;
  original.hashes.input = "bad";
  await expect(validateReferences(input, A, async () => original)).rejects.toMatchObject({ status: 409 });
  original.hashes.input = await canonicalDigest(original.effectiveInput); original.hashes.output = "bad";
  await expect(validateReferences(input, A, async () => original)).rejects.toMatchObject({ status: 409 });
});
