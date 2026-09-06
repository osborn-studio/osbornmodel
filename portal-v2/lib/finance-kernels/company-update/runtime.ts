import { z } from "zod";
import { canonicalDigest } from "@/lib/engine/digest";
import { TrialRunSchema } from "@/lib/playground/trial-contract";
import type { RunStore, RecordRunInput } from "@/lib/runs/service";
import type { RunDetail } from "@/lib/runs/history";
import type { ComputeResult } from "@/lib/engine/types";
import { readTrialMetadata } from "@/lib/runs/trial-metadata";
import { calculate, InputSchema, MODEL_ID, SKILL_ID, VERSION, type UpdateInput, type UpdateOutput, text } from "./index";
import manifest from "./manifest.json";



export const kernelDigest = manifest.digest;

const key = z.string().regex(/^[A-Za-z0-9._:\-]{8,128}$/);
export const RequestSchema = z.discriminatedUnion("action", [
 z.object({action:z.literal("sample"),idempotencyKey:key}).strict(),
 z.object({action:z.literal("preview"),input:InputSchema}).strict(),
 z.object({action:z.literal("run"),input:InputSchema,idempotencyKey:key}).strict(),
 z.object({action:z.literal("replay"),runId:z.string().uuid(),idempotencyKey:key}).strict(),
 z.object({action:z.literal("export"),runId:z.string().uuid(),format:z.enum(["json","html"])}).strict(),
 z.object({action:z.literal("feedback"),runId:z.string().uuid(),rating:z.enum(["helpful","not-helpful"]),comment:text(2000).optional()}).strict(),
]);
export class UpdateError extends Error { constructor(public status: number, message: string) { super(message); } }
export type UpdateResult = ComputeResult & { companyUpdate: UpdateOutput };
function resultEnvelope(output: UpdateOutput): UpdateResult {
  return { outputs: { ...output.summary }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [], warnings: output.gaps, companyUpdate: output };
}
export async function savedUpdate(run: RunDetail, userId: string, getOwn: GetOwn, seen = new Set<string>()):Promise<{runId:string;input:RetainedInput;output:UpdateOutput;trial:NonNullable<ReturnType<typeof readTrialMetadata>>;replayResult:RunDetail["replayResult"]}> {
  if(seen.has(run.id) || seen.size >= 32) throw new UpdateError(409,"Baseline cycle/depth limit");
  seen = new Set(seen).add(run.id);
  if (run.userId !== userId || run.skillId !== SKILL_ID || run.modelId !== MODEL_ID) throw new UpdateError(404, "Run not found");
  let trial;
  try { trial = readTrialMetadata(run); } catch { throw new UpdateError(409, "Saved trial metadata mismatch"); }
  if (!trial || trial.adapter.digest !== kernelDigest || trial.version.engineVersion !== VERSION || trial.generator.kind !== "deterministic" || trial.generator.digest !== kernelDigest || run.engineArtifactDigest !== kernelDigest || !["active", "retired"].includes(run.versionStatus)) throw new UpdateError(409, "Pinned artifact unavailable");
  if (run.status !== "succeeded" || run.modelVersion !== VERSION || run.inputSchemaVersion !== VERSION || run.outputSchemaVersion !== VERSION || trial.version.skillVersion !== VERSION || trial.version.inputSchemaVersion !== VERSION || trial.version.outputSchemaVersion !== VERSION || trial.version.releaseDigest !== kernelDigest || trial.memberId !== userId || trial.runId !== run.id) throw new UpdateError(409, "Saved version mismatch");
  if (await canonicalDigest(trial.outcome) !== await canonicalDigest({status:"succeeded",artifactIds:["output.json","output.html"]})) throw new UpdateError(409,"Saved artifact inventory mismatch");
  let input: RetainedInput;
  try { input = RetainedSchema.parse(JSON.parse(String(run.effectiveInput.payload))); } catch { throw new UpdateError(409, "Saved input schema mismatch"); }
  const retained = {payload:JSON.stringify(input)};
  if (await canonicalDigest(run.effectiveInput) !== await canonicalDigest(retained) || await canonicalDigest(run.submittedInput) !== await canonicalDigest(retained) || await canonicalDigest(run.defaultsApplied) !== await canonicalDigest({})) throw new UpdateError(409,"Saved input envelope mismatch");
  if(trial.mode === "live" || trial.adapter.version !== VERSION || trial.inputDigest !== run.hashes.input) throw new UpdateError(409,"Saved mode/version mismatch");
  const baseline=await resolveBaseline(input.baselineRunId,userId,getOwn,seen);
  if(await canonicalDigest(baseline)!==await canonicalDigest(input.baseline))throw new UpdateError(409,"Baseline lineage mismatch");
  if(trial.mode === 'sample' && !await isDemo(input,baseline,userId,getOwn))throw new UpdateError(409,'Saved sample mismatch');
  if (await canonicalDigest(input) !== run.hashes.input || await canonicalDigest(run.result) !== run.hashes.output) throw new UpdateError(409, "Stored digest mismatch");
  const expectedData = { mode: trial.mode === "sample" ? "synthetic" : "user-provided", ...dataContext(input), gaps: calculate(input.baseline.snapshot, input.current, bindingFor(input)).gaps.map(s => s.slice(0, 256)) };
  if (await canonicalDigest(trial.data) !== await canonicalDigest(expectedData) || trial.generator.implementation !== MODEL_ID) throw new UpdateError(409, "Saved provenance mismatch");
  if (await canonicalDigest({ input, mode: trial.mode, version: VERSION, digest: kernelDigest, replayOf: run.replayOfRunId ?? null }) !== run.hashes.request) throw new UpdateError(409, "Saved request mode mismatch");
  const output = (run.result as UpdateResult | null)?.companyUpdate;
  if (output && await canonicalDigest(run.result) !== await canonicalDigest(resultEnvelope(calculate(input.baseline.snapshot, input.current, bindingFor(input))))) throw new UpdateError(409, "Saved review artifact mismatch");
  if (!output) throw new UpdateError(409, "Saved artifact unavailable");
  if (run.status !== "succeeded" || trial.outcome.status !== "succeeded" || await canonicalDigest(trial.sourceProvenance) !== await canonicalDigest([{ id: "stock-monitor", title: `stock-monitor@${manifest.sourceCommit}`, checksum: kernelDigest, accessScope: "private-release" }])) throw new UpdateError(409, "Saved outcome/source mismatch");
  if (await canonicalDigest(run.resultDisplaySummary) !== await canonicalDigest(resultEnvelope(output).outputs) || await canonicalDigest(run.sourceReferences) !== await canonicalDigest(sourceReferences(input)) || await canonicalDigest(run.versionTuple) !== await canonicalDigest(trial.version)) throw new UpdateError(409, "Saved summary/binding mismatch");
  if (await canonicalDigest(run.effectiveConfig) !== run.hashes.config || run.hashes.config !== await canonicalDigest({ kernelDigest }) || run.hashes.snapshots !== await canonicalDigest([]) || run.hashes.provenance !== await canonicalDigest(sourceReferences(input)) || run.hashes.executionManifest !== await canonicalDigest({ inputHash: run.hashes.input, outputHash: run.hashes.output, kernelDigest })) throw new UpdateError(409, "Saved evidence mismatch");
  return { runId: run.id, input, output, trial, replayResult: run.replayResult };
}
export async function executeUpdate(args: { userId: string; input: UpdateInput; mode: "sample" | "upload"; idempotencyKey: string; store: RunStore; original?: RunDetail; getOwn:GetOwn }) {
  const { userId, store, original } = args;
  key.parse(args.idempotencyKey);
  if (new TextEncoder().encode(JSON.stringify(args.input)).length > 65536) throw new UpdateError(413, "Input exceeds 64 KiB");
  z.enum(["sample", "upload"]).parse(args.mode);
  const request = InputSchema.parse(args.input);
  // Reserve the new run depth before writing, so every successful save can be read back.
  const baseline=await resolveBaseline(request.baselineRunId,userId,args.getOwn,new Set(["pending-update"]));
  const input={...request,baseline};
  if (original) {
    const saved = await savedUpdate(original, userId, args.getOwn);
    if (original.status !== "succeeded") throw new UpdateError(409, "Blocked run: complete metadata and save a new run");
    if (args.mode !== saved.trial.mode || await canonicalDigest(input) !== await canonicalDigest(saved.input)) throw new UpdateError(409, "Replay must use retained input and mode");
    if (await canonicalDigest(saved.input) !== original.hashes.input || await canonicalDigest(original.result) !== original.hashes.output) throw new UpdateError(409, "Stored digest mismatch");
  }
  if (args.mode === "sample" && !await isDemo(input,baseline,userId,args.getOwn)) throw new UpdateError(422, "Sample mode requires the fixed synthetic fixture");
  const requestHash = await canonicalDigest({ input, mode: args.mode, version: VERSION, digest: kernelDigest, replayOf: original?.id ?? null });
  const prior = await store.findByIdempotency(userId, MODEL_ID, args.idempotencyKey);
  if (prior) { if (prior.requestHash !== requestHash) throw new UpdateError(409, "Idempotency conflict"); return prior; }
  if (await store.probeActiveVersion(MODEL_ID) !== VERSION) throw new UpdateError(503, "Database version unavailable");
  const startedAt = new Date().toISOString();
  const output = calculate(input.baseline.snapshot, input.current, bindingFor(input));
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
  catch { const raced = await store.findByIdempotency(userId, MODEL_ID, args.idempotencyKey); if (raced?.requestHash === requestHash) return raced; if (raced) throw new UpdateError(409, "Idempotency conflict"); throw new UpdateError(503, "Run save failed; retry with the same key"); }
}

import { SnapshotSchema, adaptOnePager, demoCurrent, type Snapshot } from './index';
import { savedOnePager, executeOnePager, validateReferences } from '../company-onepager/runtime';
import { sampleInput as onepagerSample, MODEL_ID as ONEPAGER_MODEL } from '../company-onepager';
export type GetOwn=(userId:string,runId:string)=>Promise<RunDetail|null>;
const BaselineSchema=z.object({runId:z.string().uuid(),outputHash:z.string().regex(/^sha256:[a-f0-9]{64}$/),snapshotDigest:z.string().regex(/^sha256:[a-f0-9]{64}$/),snapshot:SnapshotSchema}).strict();
const RetainedSchema=InputSchema.extend({baseline:BaselineSchema}).strict();
type RetainedInput=z.infer<typeof RetainedSchema>;
export async function resolveBaseline(runId:string,userId:string,getOwn:GetOwn,seen=new Set<string>()):Promise<z.infer<typeof BaselineSchema>> {
 if(seen.has(runId)||seen.size>=32)throw new UpdateError(409,'Baseline cycle/depth limit');
 const run=await getOwn(userId,runId);
 if(!run||run.id!==runId||run.userId!==userId)throw new UpdateError(404,'Baseline not found');
 let snapshot:Snapshot;
 if(run.modelId===ONEPAGER_MODEL && run.skillId==='research.company-onepager') {
  if(!['active','retired'].includes(run.versionStatus))throw new UpdateError(409,'Baseline artifact unavailable');
  const saved=await savedOnePager(run,userId);
  await validateReferences(saved.input,userId,getOwn);
  const payload={payload:JSON.stringify(saved.input)};
  const expectedResult={outputs:{metrics:saved.input.key_metrics.length,valuation:saved.input.valuation.length},cashflow:[],cashflowSeries:[],sensitivity:[],waterfall:[],warnings:saved.output.gaps,companyOnepager:saved.output};
  if(await canonicalDigest(run.effectiveInput)!==await canonicalDigest(payload)||await canonicalDigest(run.submittedInput)!==await canonicalDigest(payload)||await canonicalDigest(run.defaultsApplied)!==await canonicalDigest({})||await canonicalDigest(run.result)!==await canonicalDigest(expectedResult)||await canonicalDigest(run.resultDisplaySummary)!==await canonicalDigest(expectedResult.outputs))throw new UpdateError(409,'Mutable/tampered onepager baseline');
  if(saved.trial.adapter.version!=='1.0.0'||saved.trial.generator.kind!=='deterministic'||saved.trial.generator.implementation!==ONEPAGER_MODEL||saved.trial.inputDigest!==run.hashes.input||saved.trial.mode==='live'||await canonicalDigest(run.versionTuple)!==await canonicalDigest(saved.trial.version)||await canonicalDigest(run.sourceReferences)!==await canonicalDigest(saved.input.sources))throw new UpdateError(409,'Baseline binding mismatch');
  if(saved.trial.mode==='sample'&&await canonicalDigest(saved.input)!==await canonicalDigest(onepagerSample))throw new UpdateError(409,'Baseline synthetic mismatch');
  const expectedData={mode:saved.trial.mode==='sample'?'synthetic':'user-provided',asOf:saved.input.as_of,currency:saved.input.currency,unit:'per-observation',periods:[...new Set([...saved.input.key_metrics,...saved.input.valuation].map(m=>m.observation.period))],sources:saved.input.sources,gaps:saved.output.gaps.map(g=>g.slice(0,256))};
  if(await canonicalDigest(saved.trial.data)!==await canonicalDigest(expectedData)||await canonicalDigest(saved.trial.outcome)!==await canonicalDigest({status:'succeeded',artifactIds:['output.json','output.html']})||await canonicalDigest({input:saved.input,mode:saved.trial.mode,version:'1.0.0',digest:run.engineArtifactDigest,replayOf:run.replayOfRunId??null})!==run.hashes.request)throw new UpdateError(409,'Baseline provenance mismatch');
  if(await canonicalDigest(run.effectiveConfig)!==run.hashes.config||run.hashes.config!==await canonicalDigest({kernelDigest:run.engineArtifactDigest})||run.hashes.snapshots!==await canonicalDigest([])||run.hashes.provenance!==await canonicalDigest(saved.input.sources)||run.hashes.executionManifest!==await canonicalDigest({inputHash:run.hashes.input,outputHash:run.hashes.output,kernelDigest:run.engineArtifactDigest}))throw new UpdateError(409,'Baseline evidence mismatch');
  snapshot=adaptOnePager(saved.input,runId);
 } else if(run.modelId===MODEL_ID && run.skillId===SKILL_ID) {
  snapshot=(await savedUpdate(run,userId,getOwn,seen)).input.current;
 } else throw new UpdateError(409,'Wrong baseline skill/model');
 return {runId,outputHash:run.hashes.output!,snapshotDigest:await canonicalDigest(snapshot),snapshot};
}
function sourceReferences(input:RetainedInput){return input.current.sources;}
function dataContext(input:RetainedInput){return {asOf:input.current.as_of,currency:null,unit:'per-observation',periods:[...new Set(input.current.metrics.map(m=>m.observation.period))],sources:sourceReferences(input)};}
async function isDemo(input:UpdateInput,baseline:z.infer<typeof BaselineSchema>,user:string,getOwn:GetOwn){
 const run=await getOwn(user,baseline.runId);if(!run || run.modelId!==ONEPAGER_MODEL)return false;
 const saved=await savedOnePager(run,user);
 return saved.trial.mode==='sample' && await canonicalDigest(saved.input)===await canonicalDigest(onepagerSample) && await canonicalDigest(input.current)===await canonicalDigest(demoCurrent(baseline.snapshot));
}
/** Explicit two-step helper: a successful immutable baseline may remain after update failure. Same keys recover both steps. */
export async function executeDemo(args:{userId:string;idempotencyKey:string;store:RunStore;getOwn:GetOwn}) {
 key.parse(args.idempotencyKey);
 const demoKey=await canonicalDigest({demo:args.idempotencyKey});
 const baseline=await executeOnePager({userId:args.userId,input:onepagerSample,mode:'sample',idempotencyKey:demoKey,store:args.store});
 const resolved=await resolveBaseline(baseline.id,args.userId,args.getOwn);
 return executeUpdate({...args,input:{baselineRunId:baseline.id,current:demoCurrent(resolved.snapshot)},mode:'sample'});
}

function bindingFor(input:RetainedInput){return {baselineRunId:input.baselineRunId,baselineOutputHash:input.baseline.outputHash,baselineSnapshotDigest:input.baseline.snapshotDigest};}
