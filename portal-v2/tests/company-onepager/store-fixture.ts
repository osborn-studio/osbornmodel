import { kernelDigest } from "@/lib/finance-kernels/company-onepager/runtime";
import { TrialRunSchema } from "@/lib/playground/trial-contract";
import type { RecordRunInput, RunStore, StoredRun } from "@/lib/runs/service";
import type { RunDetail } from "@/lib/runs/history";
export function memoryStore() {
  const records: RecordRunInput[] = []; const details = new Map<string, RunDetail>();
  const store: RunStore = {
    async findByIdempotency(user, model, key) { const record = records.find(r => r.userId === user && r.modelId === model && r.idempotencyKey === key); if (!record) return null; const detail = [...details.values()].find(r => r.hashes.request === record.requestHash && r.userId === user); return detail ? { ...detail, requestHash: record.requestHash } as unknown as StoredRun : null; },
    async probeActiveVersion() { return "1.0.0"; },
    async record(r) {
      records.push(r); const id = crypto.randomUUID();
      const trial = { ...(r.runtimeManifest.financeTrial as object), runId: id }; TrialRunSchema.parse(trial);
      const detail = { ...r, id, modelVersion: "1.0.0", versionStatus: "active", engineArtifactDigest: kernelDigest, createdAt: new Date().toISOString(), completedAt: new Date().toISOString(), runtimeManifest: { financeTrial: trial }, hashes: { input: r.inputHash, output: r.outputHash, request: r.requestHash, config: r.configHash, snapshots: r.snapshotSetHash, provenance: r.provenanceHash, executionManifest: r.executionManifestHash }, userId: r.userId } as unknown as RunDetail;
      details.set(id, detail);
      return { ...detail, requestHash: r.requestHash } as unknown as StoredRun;
    },
  };
  return { store, records, details };
}
