import { z } from "zod";
import { canonicalDigest } from "@/lib/engine/digest";
import { TrialRunSchema } from "@/lib/playground/trial-contract";
import type { RunStore, RecordRunInput } from "@/lib/runs/service";
import type { RunDetail } from "@/lib/runs/history";
import type { ComputeResult } from "@/lib/engine/types";
import { readTrialMetadata } from "@/lib/runs/trial-metadata";
import { calculate, InputSchema, sampleInput, SKILL_ID, MODEL_ID, VERSION, type OnePagerInput, type OnePagerOutput } from "./index";
import manifest from "./manifest.json";

export const kernelDigest = manifest.digest;
export { companyOnepagerEnabled } from "@/lib/playground/finance-flags";
const key = z.string().regex(/^[A-Za-z0-9._:\-]{8,128}$/);
export const RequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sample"), idempotencyKey: key }).strict(),
  z.object({ action: z.literal("run"), mode: z.enum(["sample", "upload"]), input: InputSchema, idempotencyKey: key }).strict(),
  z.object({ action: z.literal("replay"), runId: z.string().uuid(), idempotencyKey: key }).strict(),
  z.object({ action: z.literal("feedback"), runId: z.string().uuid(), rating: z.enum(["helpful", "not-helpful"]), comment: z.string().max(2000).default("") }).strict(),
  z.object({ action: z.literal("export"), runId: z.string().uuid(), format: z.enum(["json", "html"]) }).strict(),
]);
export class OnePagerError extends Error { constructor(public status: number, message: string) { super(message); } }
export type OnePagerResult = ComputeResult & { companyOnepager: OnePagerOutput };
export async function savedOnePager(run: RunDetail, userId: string) {
  if (run.userId !== userId || run.skillId !== SKILL_ID || run.modelId !== MODEL_ID) throw new OnePagerError(404, "Run not found");
  const trial = readTrialMetadata(run);
  if (!trial || trial.adapter.digest !== kernelDigest || trial.version.engineVersion !== VERSION || trial.generator.kind !== "deterministic" || trial.generator.digest !== kernelDigest || run.engineArtifactDigest !== kernelDigest || run.versionStatus === "blocked") throw new OnePagerError(409, "Pinned artifact unavailable");
  if (run.status !== "succeeded" || run.modelVersion !== VERSION || run.inputSchemaVersion !== VERSION || run.outputSchemaVersion !== VERSION || trial.version.skillVersion !== VERSION || trial.version.inputSchemaVersion !== VERSION || trial.version.outputSchemaVersion !== VERSION || trial.version.releaseDigest !== kernelDigest || trial.memberId !== userId || trial.runId !== run.id) throw new OnePagerError(409, "Saved version mismatch");
  const input = InputSchema.parse(JSON.parse(String(run.effectiveInput.payload)));
  if (await canonicalDigest(input) !== run.hashes.input || await canonicalDigest(run.result) !== run.hashes.output) throw new OnePagerError(409, "Stored digest mismatch");
  const output = (run.result as OnePagerResult | null)?.companyOnepager;
  if (output && await canonicalDigest(output) !== await canonicalDigest(calculate(input))) throw new OnePagerError(409, "Saved template artifact mismatch");
  if (!output) throw new OnePagerError(409, "Saved artifact unavailable");
  return { runId: run.id, input, output, trial, replayResult: run.replayResult };
}
export async function executeOnePager(args: { userId: string; input: OnePagerInput; mode: "sample" | "upload"; idempotencyKey: string; store: RunStore; original?: RunDetail; getReference?: (userId: string, runId: string) => Promise<RunDetail | null> }) {
  const { userId, store, original } = args;
  key.parse(args.idempotencyKey);
  const input = InputSchema.parse(args.input);
  if (original) {
    const saved = await savedOnePager(original, userId);
    if (original.status !== "succeeded") throw new OnePagerError(409, "Blocked run: edit inputs and submit a new run");
    if (args.mode !== saved.trial.mode || await canonicalDigest(input) !== await canonicalDigest(saved.input)) throw new OnePagerError(409, "Replay must use retained input and mode");
    if (await canonicalDigest(saved.input) !== original.hashes.input || await canonicalDigest(original.result) !== original.hashes.output) throw new OnePagerError(409, "Stored digest mismatch");
  }
  await validateReferences(input, userId, args.getReference);
  const requestHash = await canonicalDigest({ input, mode: args.mode, version: VERSION, digest: kernelDigest, replayOf: original?.id ?? null });
  const prior = await store.findByIdempotency(userId, MODEL_ID, args.idempotencyKey);
  if (prior) { if (prior.requestHash !== requestHash) throw new OnePagerError(409, "Idempotency conflict"); return prior; }
  if (await store.probeActiveVersion(MODEL_ID) !== VERSION) throw new OnePagerError(503, "Database version unavailable");
  const startedAt = new Date().toISOString();
  const output = calculate(input);
  const result: OnePagerResult = { outputs: { metrics: input.key_metrics.length, valuation: input.valuation.length }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [], warnings: output.gaps, companyOnepager: output };
  const completedAt = new Date().toISOString();
  const inputHash = await canonicalDigest(input), outputHash = await canonicalDigest(result);
  const sources = input.sources;
  const version = { skillVersion: VERSION, engineVersion: VERSION, inputSchemaVersion: VERSION, outputSchemaVersion: VERSION, releaseDigest: kernelDigest };
  // SQL trigger replaces placeholder with the database-generated run id atomically.
  const trial = TrialRunSchema.parse({ schemaVersion: "1.0.0", skillId: SKILL_ID, version,
    sourceProvenance: [{ id: "stock-monitor", title: `stock-monitor@${manifest.sourceCommit}`, checksum: kernelDigest, accessScope: "private-release" }],
    adapter: { version: VERSION, digest: kernelDigest }, runId: "00000000-0000-4000-8000-000000000000", memberId: userId, idempotencyKey: args.idempotencyKey,
    startedAt, completedAt, durationMs: Date.parse(completedAt) - Date.parse(startedAt), mode: args.mode,
    data: { mode: args.mode === "sample" ? "synthetic" : "user-provided", asOf: input.as_of, currency: input.currency, unit: "per-observation", periods: [...new Set([...input.key_metrics, ...input.valuation].map(m => m.observation.period))], sources, gaps: output.gaps.map(s => s.slice(0, 256)) },
    generator: { kind: "deterministic", implementation: MODEL_ID, digest: kernelDigest }, inputDigest: inputHash,
    outcome: { status: "succeeded", artifactIds: ["output.json", "output.html"] }, exports: [], feedback: [],
  });
  const config = { kernelDigest }, configHash = await canonicalDigest(config);
  const runtimeManifest = { financeTrial: trial, kernelDigest };
  const record: RecordRunInput = {
    userId, modelId: MODEL_ID, expectedVersion: VERSION, idempotencyKey: args.idempotencyKey,
    status: "succeeded", submittedInput: { payload: JSON.stringify(input) }, effectiveInput: { payload: JSON.stringify(input) }, defaultsApplied: {}, effectiveConfig: config,
    requestHash, inputHash, outputHash, configHash, snapshotSetHash: await canonicalDigest([]), provenanceHash: await canonicalDigest(sources), executionManifestHash: await canonicalDigest({ inputHash, outputHash, kernelDigest }),
    result, resultDisplaySummary: result.outputs, inputSchemaVersion: VERSION, outputSchemaVersion: VERSION, runtimeManifest,
    replayOfRunId: original?.id ?? null, replayResult: original ? (outputHash === original.hashes.output ? "identical" : "drifted") : "not_requested", provenanceStatus: output.gaps.length ? "partial" : "complete",
    errorCode: null, errorStage: null, safeErrorMessage: null,
    correlationId: crypto.randomUUID(), skillId: SKILL_ID, runtimeKind: "model", versionTuple: version, sourceReferences: sources,
  };
  try { return await store.record(record); }
  catch { const raced = await store.findByIdempotency(userId, MODEL_ID, args.idempotencyKey); if (raced?.requestHash === requestHash) return raced; throw new OnePagerError(503, "Run save failed; retry with the same key"); }
}
export function normalizeRequest(request: z.infer<typeof RequestSchema>) {
  if (request.action === "sample") return { input: structuredClone(sampleInput), mode: "sample" as const };
  if (request.action === "run") {
    if (request.mode === "sample" && JSON.stringify(request.input) !== JSON.stringify(sampleInput)) throw new OnePagerError(422, "Sample mode requires the fixed synthetic fixture");
    return { input: request.input, mode: request.mode };
  }
  throw new OnePagerError(400, "Expected input request");
}


/** Only scalar output paths are accepted; no URL fetch, arbitrary traversal or owner override. */
export async function validateReferences(input: OnePagerInput, userId: string, getOwn?: (userId: string, id: string) => Promise<RunDetail | null>) {
  for (const metric of [...input.key_metrics, ...input.valuation]) {
    const ref = metric.observation.reference;
    if (!ref) continue;
    const run = await getOwn?.(userId, ref.runId);
    if (!run || run.userId !== userId || run.id !== ref.runId) throw new OnePagerError(404, "Referenced run not found");
    if (run.status !== "succeeded" || run.versionStatus === "blocked" || !run.result) throw new OnePagerError(409, "Referenced run unavailable");
    // Finance adapters hash normalized payload; registered Model engines hash effectiveInput.
    const originalInput = run.modelId === "finance-trading-comps" || run.modelId === MODEL_ID
      ? JSON.parse(String(run.effectiveInput.payload)) : run.effectiveInput;
    if (await canonicalDigest(originalInput) !== run.hashes.input || await canonicalDigest(run.result) !== run.hashes.output || ref.outputHash !== run.hashes.output) throw new OnePagerError(409, "Referenced run digest mismatch");
    const field = ref.path.slice("/outputs/".length);
    if (!Object.hasOwn(run.result.outputs, field) || run.result.outputs[field] !== metric.observation.value) throw new OnePagerError(422, "Referenced value does not match original path");
  }
}
