import { z } from "zod";
import { canonicalDigest } from "@/lib/engine/digest";
import { TrialRunSchema } from "@/lib/playground/trial-contract";
import type { RunStore, RecordRunInput } from "@/lib/runs/service";
import type { RunDetail } from "@/lib/runs/history";
import type { ComputeResult } from "@/lib/engine/types";
import { readTrialMetadata } from "@/lib/runs/trial-metadata";
import { calculate, InputSchema, sampleInput, modelId, type ReviewSkill, VERSION, type ReviewInput, type ReviewOutput, sourceReferences, dataContext } from "./index";
import manifest from "./manifest.json";



export const kernelDigest = manifest.digest;

const key = z.string().regex(/^[A-Za-z0-9._:\-]{8,128}$/);
export const RequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sample"), idempotencyKey: key }).strict(),
  z.object({ action: z.literal("run"), mode: z.enum(["sample", "upload"]), input: InputSchema, idempotencyKey: key }).strict(),
  z.object({ action: z.literal("replay"), runId: z.string().uuid(), idempotencyKey: key }).strict(),
  z.object({ action: z.literal("feedback"), runId: z.string().uuid(), rating: z.enum(["helpful", "not-helpful"]), comment: z.string().max(2000).default("") }).strict(),
  z.object({ action: z.literal("export"), runId: z.string().uuid(), format: z.enum(["json", "html", "csv"]) }).strict(),
]);
export class ReviewError extends Error { constructor(public status: number, message: string) { super(message); } }
export type ReviewResult = ComputeResult & { portfolioReview: ReviewOutput };
function resultEnvelope(output: ReviewOutput): ReviewResult {
  return { outputs: { ...output.summary }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [], warnings: output.gaps, portfolioReview: output };
}
export async function savedReview(run: RunDetail, userId: string, skill: ReviewSkill) {
  const SKILL_ID = skill, MODEL_ID = modelId(skill);
  if (run.userId !== userId || run.skillId !== SKILL_ID || run.modelId !== MODEL_ID) throw new ReviewError(404, "Run not found");
  let trial;
  try { trial = readTrialMetadata(run); } catch { throw new ReviewError(409, "Saved trial metadata mismatch"); }
  if (!trial || trial.adapter.digest !== kernelDigest || trial.version.engineVersion !== VERSION || trial.generator.kind !== "deterministic" || trial.generator.digest !== kernelDigest || run.engineArtifactDigest !== kernelDigest || !["active", "retired"].includes(run.versionStatus)) throw new ReviewError(409, "Pinned artifact unavailable");
  if (run.modelVersion !== VERSION || run.inputSchemaVersion !== VERSION || run.outputSchemaVersion !== VERSION || trial.version.skillVersion !== VERSION || trial.version.inputSchemaVersion !== VERSION || trial.version.outputSchemaVersion !== VERSION || trial.version.releaseDigest !== kernelDigest || trial.memberId !== userId || trial.runId !== run.id) throw new ReviewError(409, "Saved version mismatch");
  if (await canonicalDigest(trial.outcome) !== await canonicalDigest({status:"succeeded",artifactIds:["output.json","output.html","output.csv"]})) throw new ReviewError(409,"Saved artifact inventory mismatch");
  let input: ReviewInput;
  try { input = InputSchema.parse(JSON.parse(String(run.effectiveInput.payload))); } catch { throw new ReviewError(409, "Saved input schema mismatch"); }
  const retained = {payload:JSON.stringify(input)};
  if (await canonicalDigest(run.effectiveInput) !== await canonicalDigest(retained) || await canonicalDigest(run.submittedInput) !== await canonicalDigest(retained) || await canonicalDigest(run.defaultsApplied) !== await canonicalDigest({})) throw new ReviewError(409,"Saved input envelope mismatch");
  if ((trial.mode === "upload" && input.coverage !== "user-provided") || trial.mode === "live" || trial.adapter.version !== VERSION || trial.inputDigest !== run.hashes.input || (trial.mode === "sample" && await canonicalDigest(input) !== await canonicalDigest(sampleInput))) throw new ReviewError(409, "Saved mode/version mismatch");
  if (await canonicalDigest(input) !== run.hashes.input || await canonicalDigest(run.result) !== run.hashes.output) throw new ReviewError(409, "Stored digest mismatch");
  const expectedData = { mode: trial.mode === "sample" ? "synthetic" : "user-provided", ...dataContext(input), gaps: calculate(input, skill).gaps.map(s => s.slice(0, 256)) };
  if (await canonicalDigest(trial.data) !== await canonicalDigest(expectedData) || trial.generator.implementation !== MODEL_ID) throw new ReviewError(409, "Saved provenance mismatch");
  if (await canonicalDigest({ input, mode: trial.mode, version: VERSION, digest: kernelDigest, replayOf: run.replayOfRunId ?? null }) !== run.hashes.request) throw new ReviewError(409, "Saved request mode mismatch");
  const output = (run.result as ReviewResult | null)?.portfolioReview;
  if (output && await canonicalDigest(run.result) !== await canonicalDigest(resultEnvelope(calculate(input, skill)))) throw new ReviewError(409, "Saved review artifact mismatch");
  if (!output) throw new ReviewError(409, "Saved artifact unavailable");
  if ((output.status === "succeeded") !== (run.status === "succeeded") || trial.outcome.status !== output.status || await canonicalDigest(trial.sourceProvenance) !== await canonicalDigest([{ id: "stock-monitor", title: `stock-monitor@${manifest.sourceCommit}`, checksum: kernelDigest, accessScope: "private-release" }])) throw new ReviewError(409, "Saved outcome/source mismatch");
  if (await canonicalDigest(run.resultDisplaySummary) !== await canonicalDigest(resultEnvelope(output).outputs) || await canonicalDigest(run.sourceReferences) !== await canonicalDigest(sourceReferences(input)) || await canonicalDigest(run.versionTuple) !== await canonicalDigest(trial.version)) throw new ReviewError(409, "Saved summary/binding mismatch");
  if (await canonicalDigest(run.effectiveConfig) !== run.hashes.config || run.hashes.config !== await canonicalDigest({ kernelDigest }) || run.hashes.snapshots !== await canonicalDigest([]) || run.hashes.provenance !== await canonicalDigest(sourceReferences(input)) || run.hashes.executionManifest !== await canonicalDigest({ inputHash: run.hashes.input, outputHash: run.hashes.output, kernelDigest })) throw new ReviewError(409, "Saved evidence mismatch");
  return { runId: run.id, input, output, trial, replayResult: run.replayResult };
}
export async function executeReview(args: { userId: string; skill: ReviewSkill; input: ReviewInput; mode: "sample" | "upload"; idempotencyKey: string; store: RunStore; original?: RunDetail }) {
  const { userId, store, original, skill } = args;
  const SKILL_ID = skill, MODEL_ID = modelId(skill);
  key.parse(args.idempotencyKey);
  if (new TextEncoder().encode(JSON.stringify(args.input)).length > 65536) throw new ReviewError(413, "Input exceeds 64 KiB");
  z.enum(["sample", "upload"]).parse(args.mode);
  const input = InputSchema.parse(args.input);
  if (args.mode === "upload" && input.coverage !== "user-provided") throw new ReviewError(422, "Upload requires user-provided coverage");
  if (original) {
    const saved = await savedReview(original, userId, skill);
    if (original.status !== "succeeded") throw new ReviewError(409, "Blocked run: complete metadata and save a new run");
    if (args.mode !== saved.trial.mode || await canonicalDigest(input) !== await canonicalDigest(saved.input)) throw new ReviewError(409, "Replay must use retained input and mode");
    if (await canonicalDigest(saved.input) !== original.hashes.input || await canonicalDigest(original.result) !== original.hashes.output) throw new ReviewError(409, "Stored digest mismatch");
  }
  if (args.mode === "sample" && await canonicalDigest(input) !== await canonicalDigest(sampleInput)) throw new ReviewError(422, "Sample mode requires the fixed synthetic fixture");
  const requestHash = await canonicalDigest({ input, mode: args.mode, version: VERSION, digest: kernelDigest, replayOf: original?.id ?? null });
  const prior = await store.findByIdempotency(userId, MODEL_ID, args.idempotencyKey);
  if (prior) { if (prior.requestHash !== requestHash) throw new ReviewError(409, "Idempotency conflict"); return prior; }
  if (await store.probeActiveVersion(MODEL_ID) !== VERSION) throw new ReviewError(503, "Database version unavailable");
  const startedAt = new Date().toISOString();
  const output = calculate(input, skill);
  const result = resultEnvelope(output);
  const completedAt = new Date().toISOString();
  const inputHash = await canonicalDigest(input), outputHash = await canonicalDigest(result);
  const sources = sourceReferences(input);
  const version = { skillVersion: VERSION, engineVersion: VERSION, inputSchemaVersion: VERSION, outputSchemaVersion: VERSION, releaseDigest: kernelDigest };
  // SQL trigger replaces placeholder with the database-generated run id atomically.
  const trial = TrialRunSchema.parse({ schemaVersion: "1.0.0", skillId: SKILL_ID, version,
    sourceProvenance: [{ id: "stock-monitor", title: `stock-monitor@${manifest.sourceCommit}`, checksum: kernelDigest, accessScope: "private-release" }],
    adapter: { version: VERSION, digest: kernelDigest }, runId: "00000000-0000-4000-8000-000000000000", memberId: userId, idempotencyKey: args.idempotencyKey,
    startedAt, completedAt, durationMs: Date.parse(completedAt) - Date.parse(startedAt), mode: args.mode,
    data: { mode: args.mode === "sample" ? "synthetic" : "user-provided", ...dataContext(input), gaps: output.gaps.map(s => s.slice(0, 256)) },
    generator: { kind: "deterministic", implementation: MODEL_ID, digest: kernelDigest }, inputDigest: inputHash,
    outcome: { status: "succeeded", artifactIds: ["output.json", "output.html", "output.csv"] }, exports: [], feedback: [],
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
  catch { const raced = await store.findByIdempotency(userId, MODEL_ID, args.idempotencyKey); if (raced?.requestHash === requestHash) return raced; if (raced) throw new ReviewError(409, "Idempotency conflict"); throw new ReviewError(503, "Run save failed; retry with the same key"); }
}
export function normalizeRequest(request: z.infer<typeof RequestSchema>) {
  if (request.action === "sample") return { input: structuredClone(sampleInput), mode: "sample" as const };
  if (request.action === "run") {
    if (request.mode === "sample" && JSON.stringify(request.input) !== JSON.stringify(sampleInput)) throw new ReviewError(422, "Sample mode requires the fixed synthetic fixture");
    return { input: request.input, mode: request.mode };
  }
  throw new ReviewError(400, "Expected input request");
}


