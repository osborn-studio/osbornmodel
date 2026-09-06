import { z } from "zod";
import { canonicalDigest } from "@/lib/engine/digest";
import { TrialRunSchema } from "@/lib/playground/trial-contract";
import type { RunStore, RecordRunInput } from "@/lib/runs/service";
import type { RunDetail } from "@/lib/runs/history";
import type { ComputeResult } from "@/lib/engine/types";
import { readTrialMetadata } from "@/lib/runs/trial-metadata";
import { calculate, InputSchema, MethodologySchema, sampleInput, SKILL_ID, MODEL_ID, VERSION, type CompsInput, type CompsOutput } from "./index";
import { parseCSV } from "./csv";
import manifest from "./manifest.json";

export const kernelDigest = manifest.digest;
export { tradingCompsEnabled } from "@/lib/playground/finance-flags";
const key = z.string().regex(/^[A-Za-z0-9._:\-]{8,128}$/);
export const RequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sample"), idempotencyKey: key }).strict(),
  z.object({ action: z.literal("run"), mode: z.enum(["sample", "upload"]), input: InputSchema, idempotencyKey: key }).strict(),
  z.object({ action: z.literal("csv"), csv: z.string().max(131072), methodology: MethodologySchema, idempotencyKey: key }).strict(),
  z.object({ action: z.literal("replay"), runId: z.string().uuid(), idempotencyKey: key }).strict(),
  z.object({ action: z.literal("export"), runId: z.string().uuid(), format: z.enum(["json", "csv"]) }).strict(),
]);
export class CompsError extends Error { constructor(public status: number, message: string) { super(message); } }
export type CompsResult = ComputeResult & { tradingComps: CompsOutput };
export function savedComps(run: RunDetail, userId: string) {
  if (run.userId !== userId || run.skillId !== SKILL_ID || run.modelId !== MODEL_ID) throw new CompsError(404, "Run not found");
  const trial = readTrialMetadata(run);
  if (!trial || trial.adapter.digest !== kernelDigest || trial.version.engineVersion !== VERSION || trial.generator.kind !== "deterministic" || trial.generator.digest !== kernelDigest || run.engineArtifactDigest !== kernelDigest || run.versionStatus === "blocked") throw new CompsError(409, "Pinned artifact unavailable");
  const input = InputSchema.parse(JSON.parse(String(run.effectiveInput.payload)));
  const output = (run.result as CompsResult | null)?.tradingComps;
  if (!output) throw new CompsError(409, "Saved artifact unavailable");
  return { runId: run.id, input, output, trial, replayResult: run.replayResult };
}
export async function executeComps(args: { userId: string; input: CompsInput; mode: "sample" | "upload"; idempotencyKey: string; store: RunStore; original?: RunDetail }) {
  const { userId, store, original } = args;
  key.parse(args.idempotencyKey);
  const input = InputSchema.parse(args.input);
  if (original) {
    const saved = savedComps(original, userId);
    if (original.status !== "succeeded") throw new CompsError(409, "Blocked run: edit inputs and submit a new run");
    if (args.mode !== saved.trial.mode || await canonicalDigest(input) !== await canonicalDigest(saved.input)) throw new CompsError(409, "Replay must use retained input and mode");
    if (await canonicalDigest(saved.input) !== original.hashes.input || await canonicalDigest(original.result) !== original.hashes.output) throw new CompsError(409, "Stored digest mismatch");
  }
  const requestHash = await canonicalDigest({ input, mode: args.mode, version: VERSION, digest: kernelDigest, replayOf: original?.id ?? null });
  const prior = await store.findByIdempotency(userId, MODEL_ID, args.idempotencyKey);
  if (prior) { if (prior.requestHash !== requestHash) throw new CompsError(409, "Idempotency conflict"); return prior; }
  if (await store.probeActiveVersion(MODEL_ID) !== VERSION) throw new CompsError(503, "Database version unavailable");
  const startedAt = new Date().toISOString();
  const output = calculate(input);
  const result: CompsResult = { outputs: { included: output.peers.length, excluded: output.excluded.length }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [], warnings: output.gaps, tradingComps: output };
  const completedAt = new Date().toISOString();
  const inputHash = await canonicalDigest(input), outputHash = await canonicalDigest(result);
  const sources = [...new Set(input.peers.flatMap(p => p.source_document_ids))].map(id => ({ id, title: id }));
  const version = { skillVersion: VERSION, engineVersion: VERSION, inputSchemaVersion: VERSION, outputSchemaVersion: VERSION, releaseDigest: kernelDigest };
  // SQL trigger replaces placeholder with the database-generated run id atomically.
  const trial = TrialRunSchema.parse({ schemaVersion: "1.0.0", skillId: SKILL_ID, version,
    sourceProvenance: [{ id: "stock-monitor", title: `stock-monitor@${manifest.sourceCommit}`, checksum: kernelDigest, accessScope: "private-release" }],
    adapter: { version: VERSION, digest: kernelDigest }, runId: "00000000-0000-4000-8000-000000000000", memberId: userId, idempotencyKey: args.idempotencyKey,
    startedAt, completedAt, durationMs: Date.parse(completedAt) - Date.parse(startedAt), mode: args.mode,
    data: { mode: args.mode === "sample" ? "synthetic" : "user-provided", asOf: input.as_of, currency: input.currency, unit: input.unit, periods: [input.period_basis.ltm, input.period_basis.ntm], sources, gaps: output.gaps.map(s => s.slice(0, 256)) },
    generator: { kind: "deterministic", implementation: MODEL_ID, digest: kernelDigest }, inputDigest: inputHash,
    outcome: output.status === "succeeded" ? { status: "succeeded", artifactIds: ["output.json", "output.csv"] } : { status: "blocked", code: "NO_COMPARABLE_PEERS", message: "No peers meet the methodology; inspect exclusions" }, exports: [], feedback: [],
  });
  const config = { decimals: input.decimals, kernelDigest }, configHash = await canonicalDigest(config);
  const runtimeManifest = { financeTrial: trial, kernelDigest };
  const record: RecordRunInput = {
    userId, modelId: MODEL_ID, expectedVersion: VERSION, idempotencyKey: args.idempotencyKey,
    status: output.status === "succeeded" ? "succeeded" : "failed", submittedInput: { payload: JSON.stringify(input) }, effectiveInput: { payload: JSON.stringify(input) }, defaultsApplied: {}, effectiveConfig: config,
    requestHash, inputHash, outputHash, configHash, snapshotSetHash: await canonicalDigest([]), provenanceHash: await canonicalDigest(sources), executionManifestHash: await canonicalDigest({ inputHash, outputHash, kernelDigest }),
    result, resultDisplaySummary: result.outputs, inputSchemaVersion: VERSION, outputSchemaVersion: VERSION, runtimeManifest,
    replayOfRunId: original?.id ?? null, replayResult: original ? (outputHash === original.hashes.output ? "identical" : "drifted") : "not_requested", provenanceStatus: output.gaps.length ? "partial" : "complete",
    errorCode: output.status === "blocked" ? "NO_COMPARABLE_PEERS" : null, errorStage: output.status === "blocked" ? "validation" : null, safeErrorMessage: output.status === "blocked" ? "No comparable peers" : null,
    correlationId: crypto.randomUUID(), skillId: SKILL_ID, runtimeKind: "model", versionTuple: version, sourceReferences: sources,
  };
  try { return await store.record(record); }
  catch { const raced = await store.findByIdempotency(userId, MODEL_ID, args.idempotencyKey); if (raced?.requestHash === requestHash) return raced; throw new CompsError(503, "Run save failed; retry with the same key"); }
}
export function normalizeRequest(request: z.infer<typeof RequestSchema>) {
  if (request.action === "sample") return { input: structuredClone(sampleInput), mode: "sample" as const };
  if (request.action === "csv") return { input: InputSchema.parse({ ...request.methodology, peers: parseCSV(request.csv) }), mode: "upload" as const };
  if (request.action === "run") return { input: request.input, mode: request.mode };
  throw new CompsError(400, "Expected input request");
}
