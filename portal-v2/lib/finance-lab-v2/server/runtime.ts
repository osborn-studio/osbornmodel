import "server-only";
import { z } from "zod";
import { canonicalDigest } from "@/lib/engine/digest";
import type { ComputeResult } from "@/lib/engine/types";
import type { RecordRunInput, RunStore } from "@/lib/runs/service";
import type { RunDetail } from "@/lib/runs/history";
import { calculationOutputSchema, type CalculationOutput } from "../calculations";
import { CalculationError, calculationDescriptors, keySchema, KERNEL_DIGEST, metadataSchema, MODEL_IDS, requestSchema, sampleIdFor, skillIdSchema, VERSION, type CalculationMetadata, type CalculationMode, type CalculationSkillId } from "./contract";

export interface NormalizedCalculation { input: unknown; mode: CalculationMode; derivedFromSampleId: string | null }
export interface SavedCalculation {
  runId: string; createdAt: string; modelId: string; input: unknown; output: CalculationOutput;
  meta: CalculationMetadata; replayResult: RunDetail["replayResult"];
}
type CalculationResult = ComputeResult & { financeLabCalculation: CalculationOutput };
function envelope(output: CalculationOutput): CalculationResult {
  const outputs = Object.fromEntries(Object.entries(output.summary).filter((entry): entry is [string, number] => typeof entry[1] === "number"));
  return { outputs, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [], warnings: output.warnings, financeLabCalculation: output };
}
async function validateInput(skillId: CalculationSkillId, raw: unknown, mode: CalculationMode, derivedFromSampleId: string | null) {
  const descriptor = calculationDescriptors[skillId];
  let input; let output: CalculationOutput;
  try { input = descriptor.inputSchema.parse(raw); output = descriptor.calculate(input); }
  catch (error) {
    if (error instanceof z.ZodError) throw error;
    throw new CalculationError(422, "INVALID_INPUT", "Input failed source, date, or calculation constraints. Check source IDs, dates, units and model assumptions.");
  }
  if (mode === "sample" && await canonicalDigest(input) !== await canonicalDigest(descriptor.sample)) throw new CalculationError(422, "SAMPLE_EDITED", "Edited samples require explicit sample_derived mode.");
  if ((mode === "sample_derived" && derivedFromSampleId !== sampleIdFor(skillId)) || (mode !== "sample_derived" && derivedFromSampleId !== null)) throw new CalculationError(422, "SAMPLE_LINEAGE_INVALID", "Sample-derived mode requires this skill's exact sample ID; other modes must not declare a parent sample.");
  if ((mode === "user" && output.provenance.inputMode !== "user_provided") || (mode !== "user" && output.provenance.inputMode !== "synthetic")) throw new CalculationError(422, "MODE_MISMATCH", "Input provenance must match the explicitly selected user or synthetic mode.");
  return { input, output };
}
export async function normalizeCalculation(skill: CalculationSkillId, raw: unknown): Promise<NormalizedCalculation> {
  const skillId = skillIdSchema.parse(skill); const request = requestSchema.parse(raw);
  if (request.action === "sample") return { input: structuredClone(calculationDescriptors[skillId].sample), mode: "sample", derivedFromSampleId: null };
  if (request.action !== "run") throw new CalculationError(422, "INPUT_REQUIRED", "Expected a sample or run request.");
  const derivedFromSampleId = request.derivedFromSampleId ?? null;
  const { input } = await validateInput(skillId, request.input, request.mode, derivedFromSampleId);
  return { input, mode: request.mode, derivedFromSampleId };
}
const config = { namespace: "finance-lab-calculation", version: VERSION, kernelDigest: KERNEL_DIGEST, canonicalization: "jcs-v8-v1" };
const versionTuple = { skillVersion: VERSION, engineVersion: VERSION, inputSchemaVersion: VERSION, outputSchemaVersion: VERSION, releaseDigest: KERNEL_DIGEST };
const requestIdentity = (meta: CalculationMetadata) => ({ skillId: meta.skillId, modelId: meta.modelId, memberId: meta.memberId, inputHash: meta.inputHash, mode: meta.mode, derivedFromSampleId: meta.derivedFromSampleId, version: meta.version, kernelDigest: meta.kernelDigest, replayOfRunId: meta.replayOfRunId });
const integrityError = () => new CalculationError(409, "SAVED_EVIDENCE_MISMATCH", "Saved calculation version or evidence does not match the pinned candidate. Replay/export refused.");

/** Exact owner/skill/version/hash checks. No v1 financeTrial adapters or schemas. */
export async function savedCalculation(run: RunDetail, owner: string, skillId: CalculationSkillId): Promise<SavedCalculation> {
  if (run.userId !== owner || run.skillId !== skillId || run.modelId !== MODEL_IDS[skillId]) throw new CalculationError(404, "RUN_NOT_FOUND", "Run not found");
  try {
    const meta = metadataSchema.parse(run.runtimeManifest.financeLabCalculation);
    if (run.status !== "succeeded" || !run.completedAt || !["active", "retired"].includes(run.versionStatus) || run.modelVersion !== VERSION || run.engineArtifactDigest !== KERNEL_DIGEST || run.inputSchemaVersion !== VERSION || run.outputSchemaVersion !== VERSION || meta.memberId !== owner || meta.skillId !== skillId || meta.modelId !== run.modelId || meta.replayOfRunId !== run.replayOfRunId || meta.sampleId !== sampleIdFor(skillId)) throw integrityError();
    const raw = JSON.parse(String(run.effectiveInput.payload));
    const { input, output: expected } = await validateInput(skillId, raw, meta.mode, meta.derivedFromSampleId);
    const output = calculationOutputSchema.parse((run.result as CalculationResult | null)?.financeLabCalculation);
    const expectedResult = envelope(expected);
    const expectedManifest = { financeLabCalculation: meta };
    const identities: [unknown, string | null][] = [
      [input, run.hashes.input], [run.result, run.hashes.output], [expectedResult, run.hashes.output], [config, run.hashes.config], [run.effectiveConfig, run.hashes.config],
      [[], run.hashes.snapshots], [output.provenance, run.hashes.provenance], [requestIdentity(meta), run.hashes.request],
      [{ manifest: expectedManifest, inputHash: meta.inputHash, outputHash: meta.outputHash, configHash: run.hashes.config }, run.hashes.executionManifest],
      [calculationDescriptors[skillId].sample, meta.sampleHash], [versionTuple, await canonicalDigest(run.versionTuple)],
      [output.checks, await canonicalDigest(run.checks)], [output.warnings, await canonicalDigest(run.warnings)], [output.provenance.sources, await canonicalDigest(run.sourceReferences)],
      [expectedResult.outputs, await canonicalDigest(run.resultDisplaySummary)],
      [run.effectiveInput, await canonicalDigest(run.submittedInput)], [{}, await canonicalDigest(run.defaultsApplied)],
      [expectedManifest, await canonicalDigest(run.runtimeManifest)],
    ];
    if (meta.inputHash !== run.hashes.input || meta.outputHash !== run.hashes.output || run.runtimeKind !== "model" || run.parentRunId !== null || run.context !== null || run.workflowRevision !== null || run.provenanceStatus !== "partial"
      || run.replayResult !== (meta.replayOfRunId ? "identical" : "not_requested") || run.replayDiff.length !== 0 || run.replayUnavailableReason !== null
      || run.errorCode !== null || run.errorStage !== null || run.safeErrorMessage !== null) throw integrityError();
    for (const [value, digest] of identities) if (await canonicalDigest(value) !== digest) throw integrityError();
    return { runId: run.id, createdAt: run.createdAt, modelId: run.modelId, input, output, meta, replayResult: run.replayResult };
  } catch { throw integrityError(); }
}

export async function executeCalculation(args: { userId: string; skillId: CalculationSkillId; input: unknown; mode: CalculationMode; derivedFromSampleId?: string | null; idempotencyKey: string; store: RunStore; original?: RunDetail }) {
  const skillId = skillIdSchema.parse(args.skillId); keySchema.parse(args.idempotencyKey);
  const { input, output } = await validateInput(skillId, args.input, args.mode, args.derivedFromSampleId ?? null);
  const result = envelope(output); const inputHash = await canonicalDigest(input); const outputHash = await canonicalDigest(result);
  if (args.original) {
    const original = await savedCalculation(args.original, args.userId, skillId);
    if (original.meta.inputHash !== inputHash || original.meta.mode !== args.mode || original.meta.derivedFromSampleId !== (args.derivedFromSampleId ?? null)) throw new CalculationError(409, "REPLAY_INPUT_MISMATCH", "Replay must use retained input and mode.");
    if (args.original.hashes.output !== outputHash) throw new CalculationError(409, "REPLAY_DRIFT", "Pinned calculation output drifted; replay refused.");
  }
  const meta = metadataSchema.parse({ schemaVersion: "finance-lab-calculation/2.0.0", skillId, modelId: MODEL_IDS[skillId], memberId: args.userId, version: VERSION, kernelDigest: KERNEL_DIGEST, mode: args.mode, derivedFromSampleId: args.derivedFromSampleId ?? null, sampleId: sampleIdFor(skillId), sampleHash: await canonicalDigest(calculationDescriptors[skillId].sample), inputHash, outputHash, replayOfRunId: args.original?.id ?? null, verificationStatus: "candidate", runtime: "vercel-nodejs" });
  const requestHash = await canonicalDigest(requestIdentity(meta));
  const prior = await args.store.findByIdempotency(args.userId, MODEL_IDS[skillId], args.idempotencyKey);
  if (prior) { if (prior.requestHash !== requestHash) throw new CalculationError(409, "IDEMPOTENCY_CONFLICT", "Idempotency conflict"); return prior; }
  if (!args.original && await args.store.probeActiveVersion(MODEL_IDS[skillId]) !== VERSION) throw new CalculationError(503, "VERSION_UNAVAILABLE", "Database version unavailable");
  const runtimeManifest = { financeLabCalculation: meta }; const configHash = await canonicalDigest(config);
  const record: RecordRunInput = {
    userId: args.userId, modelId: MODEL_IDS[skillId], expectedVersion: VERSION, idempotencyKey: args.idempotencyKey,
    status: "succeeded", submittedInput: { payload: JSON.stringify(input) }, effectiveInput: { payload: JSON.stringify(input) }, defaultsApplied: {}, effectiveConfig: config,
    requestHash, inputHash, outputHash, configHash, snapshotSetHash: await canonicalDigest([]), provenanceHash: await canonicalDigest(output.provenance), executionManifestHash: await canonicalDigest({ manifest: runtimeManifest, inputHash, outputHash, configHash }),
    result, resultDisplaySummary: result.outputs, inputSchemaVersion: VERSION, outputSchemaVersion: VERSION, runtimeManifest,
    replayOfRunId: args.original?.id ?? null, replayResult: args.original ? "identical" : "not_requested", provenanceStatus: "partial",
    errorCode: null, errorStage: null, safeErrorMessage: null, correlationId: crypto.randomUUID(), skillId, runtimeKind: "model", context: null, versionTuple,
    checks: output.checks, warnings: output.warnings, sourceReferences: output.provenance.sources,
  };
  try { return await args.store.record(record); }
  catch {
    const raced = await args.store.findByIdempotency(args.userId, MODEL_IDS[skillId], args.idempotencyKey);
    if (raced?.requestHash === requestHash) return raced;
    if (raced) throw new CalculationError(409, "IDEMPOTENCY_CONFLICT", "Idempotency conflict");
    throw new CalculationError(503, "SAVE_FAILED", "Run save failed; retry with the same idempotency key.");
  }
}
