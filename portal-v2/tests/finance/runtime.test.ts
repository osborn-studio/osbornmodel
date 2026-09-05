import { describe, expect, it } from "vitest";
import { executeComps, savedComps, type CompsResult } from "@/lib/finance-kernels/trading-comps/runtime";
import { sampleInput, SKILL_ID } from "@/lib/finance-kernels/trading-comps";
import { memoryStore } from "./store-fixture";
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
describe("F1 durable service", () => {
  it("binds F0 metadata, persists refreshable input/result and replays identically", async () => {
    const { store, records, details } = memoryStore();
    const args = { store, userId: A, input: sampleInput, mode: "sample" as const, idempotencyKey: "normal-run-1" };
    const run = await executeComps(args); const detail = details.get(run.id)!;
    const saved = savedComps(detail, A);
    expect(saved.trial).toMatchObject({ memberId: A, runId: run.id, mode: "sample", skillId: SKILL_ID });
    expect(saved.input).toEqual(sampleInput); expect(saved.output.peers[0].enterprise_value).toBe(115);
    const replay = await executeComps({ ...args, original: detail, idempotencyKey: "replay-run-1" });
    expect(replay.replayResult).toBe("identical"); expect(records[1].replayOfRunId).toBe(run.id);
    expect((replay.result as CompsResult).tradingComps).toEqual(saved.output);
    expect(savedComps(details.get(replay.id)!, A).trial.runId).toBe(replay.id);
  });
  it("A/B isolation holds even for an incorrectly broad history-store response", async () => {
    const { store, details, records } = memoryStore();
    const args = { store, userId: A, input: sampleInput, mode: "upload" as const, idempotencyKey: "shared-key-1" };
    const a = await executeComps(args); const original = details.get(a.id)!;
    expect(() => savedComps(original, B)).toThrow("Run not found");
    await expect(executeComps({ ...args, userId: B, original })).rejects.toMatchObject({ status: 404 });
    const b = await executeComps({ ...args, userId: B }); expect(a.id).not.toBe(b.id); expect(records).toHaveLength(2);
  });
  it("blocked runs retain gaps and fail-safe commit/version/integrity checks", async () => {
    const { store, details } = memoryStore(); const args = { store, userId: A, input: { ...sampleInput, peers: [] }, mode: "upload" as const, idempotencyKey: "blocked-key-1" };
    const r = await executeComps(args); expect(r.status).toBe("failed"); expect(savedComps(details.get(r.id)!, A).trial.outcome.status).toBe("blocked");
    await expect(executeComps({ ...args, idempotencyKey: "version-key", store: { ...store, probeActiveVersion: async () => "0.0.1" } })).rejects.toMatchObject({ status: 503 });
    await expect(executeComps({ ...args, idempotencyKey: "failure-key", store: { ...store, record: async () => { throw Error("db"); } } })).rejects.toMatchObject({ status: 503 });
    const tampered = { ...details.get(r.id)!, engineArtifactDigest: "wrong" }; expect(() => savedComps(tampered, A)).toThrow("Pinned artifact");
  });
  it("same key cannot alias changed inputs", async () => {
    const { store } = memoryStore(); const args = { store, userId: A, input: sampleInput, mode: "sample" as const, idempotencyKey: "conflict-key" };
    const first = await executeComps(args);
    // Real store returns requestHash, emulated explicitly for this dedup check.
    const dedupStore = { ...store, findByIdempotency: async () => first };
    expect((await executeComps({ ...args, store: dedupStore })).id).toBe(first.id);
    await expect(executeComps({ ...args, store: dedupStore, input: { ...sampleInput, decimals: 1 } })).rejects.toMatchObject({ status: 409 });
  });
});
