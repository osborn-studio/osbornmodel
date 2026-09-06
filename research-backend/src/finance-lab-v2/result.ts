import type { ResearchResult } from './engine';
import { canonicalJson, enumeration, fail, hashValue, list, MODEL_ADAPTER_VERSION, parseModelJson, record, resolveModelFacts, text, validateFacts, validatePacket } from './evidence';
import { computeResearchAnalytics } from './analytics';
import { isResearchSkillId } from './methods';
import { deriveReviewedState, RESEARCH_LIMITATIONS, strings, validateAnalysis, validateReview } from './report-contract';
import { getResearchSample } from './samples';

function same(actual: unknown, expected: unknown, field: string): void {
  if (canonicalJson(actual) !== canonicalJson(expected)) fail('INVALID_RETAINED_RESULT', `${field} failed retained-result validation`);
}
/** Pure boundary for backend retrieval and portal Model retention. Recomputes provenance and arithmetic; does not rerun AI or imply human review. */
export function validateResearchResult(raw: unknown): ResearchResult {
  const output = record(raw, ['skillId', 'packet', 'mode', 'derivedFromSampleId', 'schema', 'status', 'reviewLabel', 'facts', 'extraction', 'modelTrace', 'calculations', 'analysis', 'review', 'quarantinedFactIds', 'missingEvidence', 'sourceWarnings', 'coverage', 'runtime', 'limitations', 'outputHash'], 'research result');
  if (output.schema !== 'finance-research-result/v2' || output.status !== 'needs-human-review' || output.reviewLabel !== 'AI evidence review; not human verification') fail('INVALID_RETAINED_RESULT', 'Research result has an unsupported schema or review claim');
  const skillId = text(output.skillId, 'skillId', 100);
  if (!isResearchSkillId(skillId)) fail('UNSUPPORTED_SKILL', 'Unsupported research result skill');
  const mode = enumeration(output.mode, ['sample', 'sample_derived', 'user'] as const, 'mode');
  const source = record(output.packet, ['entity', 'asOf', 'currency', 'question', 'documents', 'hash'], 'packet');
  const documents = list(source.documents, 'documents', 1, 16).map(rawDocument => {
    const document = record(rawDocument, ['id', 'locator', 'date', 'text', 'hash', 'authenticity'], 'document');
    return { id: document.id, locator: document.locator, date: document.date, text: document.text };
  });
  const packet = validatePacket({ entity: source.entity, asOf: source.asOf, currency: source.currency, question: source.question, documents });
  same(output.packet, packet, 'source packet');
  if (mode !== 'user') {
    const sample = getResearchSample(skillId);
    if (output.derivedFromSampleId !== sample.sampleId || (packet.hash === validatePacket(sample.packet).hash) !== (mode === 'sample')) fail('INVALID_SAMPLE_LINEAGE', 'Retained sample lineage is invalid');
  } else if (output.derivedFromSampleId !== null) fail('INVALID_SAMPLE_LINEAGE', 'User results cannot imply synthetic lineage');
  const rawFacts = list(output.facts, 'facts', 1, 60).map(rawFact => {
    const fact = record(rawFact, ['id', 'entity', 'metric', 'period', 'unit', 'currency', 'basis', 'role', 'value', 'evidence', 'provenanceCheck', 'review', 'comparisonPeriod'], 'fact');
    const { provenanceCheck: _provenance, review: _review, evidence, ...fields } = fact;
    return { ...fields, evidence: list(evidence, 'evidence', 1, 4).map(rawCitation => {
      const cite = record(rawCitation, ['sourceId', 'locator', 'quote', 'sourceHash', 'start', 'end'], 'citation');
      return { sourceId: cite.sourceId, locator: cite.locator, quote: cite.quote };
    }) };
  });
  const facts = validateFacts(rawFacts, packet);
  same(output.facts, facts, 'facts and exact spans');
  const modelTrace=record(output.modelTrace,['adapterVersion','responses','warnings'],'model trace');
  same(modelTrace.adapterVersion,MODEL_ADAPTER_VERSION,'model adapter version');
  const traceResponses=list(modelTrace.responses,'model responses',3,3).map((value,index)=>{
    const response=record(value,['stage','raw','hash','outerFenceRemoved'],'model response');
    same(response.stage,['extraction','synthesis','review'][index],'model stage ordering');
    const original=text(response.raw,'model response raw',100000),parsed=parseModelJson(original);
    same(response.hash,hashValue(original),'model response hash');same(response.outerFenceRemoved,parsed.outerFenceRemoved,'model envelope adapter');
    return {stage:response.stage as string,value:parsed.value,outerFenceRemoved:parsed.outerFenceRemoved};
  });
  const adapterWarnings=traceResponses.filter(r=>r.outerFenceRemoved).map(r=>`${r.stage}: 已移除模型输出的唯一外层 JSON 代码围栏；原始响应和哈希已保留，未修复内容。`);
  same(modelTrace.warnings,adapterWarnings,'model adapter warnings');
  const tracedExtraction=record(traceResponses[0].value,['facts','missingEvidence','sourceWarnings'],'traced extraction');
  same(resolveModelFacts(tracedExtraction.facts,packet),facts,'raw extraction to exact source facts');
  const calculations = computeResearchAnalytics(skillId, facts, packet);
  const rawAnalysis = record(output.analysis, ['items', 'assumptions', 'missingEvidence'], 'analysis');
  const items = list(rawAnalysis.items, 'items', 1, 10).map(rawItem => {
    const item = record(rawItem, ['id', 'kind', 'statement', 'label', 'factIds', 'calculationIds', 'assumptionIds', 'counterevidenceFactIds', 'falsifier', 'availability', 'missingEvidence', 'aiStatus'], 'analysis item');
    const { aiStatus: _status, ...fields } = item; return fields;
  });
  const analysis = validateAnalysis({ ...rawAnalysis, items }, skillId, facts, calculations);
  same(validateAnalysis(traceResponses[1].value,skillId,facts,calculations),analysis,'raw synthesis to retained analysis');
  const targets = [...facts.map(f => f.id), ...calculations.filter(c => c.status === 'calculated').map(c => c.id), ...analysis.assumptions.map(a => a.id), ...analysis.items.map(a => a.id)];
  const review = validateReview(output.review, skillId, targets, packet.documents.map(d => d.id));
  same(validateReview(traceResponses[2].value,skillId,targets,packet.documents.map(d=>d.id)),review,'raw reviewer to retained review');
  const derived = deriveReviewedState(facts, calculations, analysis, review);
  same(output.calculations, derived.calculations, 'calculations and propagated uncertainty');
  same(output.analysis, derived.analysis, 'analysis and propagated uncertainty');
  same(output.quarantinedFactIds, derived.quarantinedFactIds, 'quarantined facts');
  const missingEvidence = strings(output.missingEvidence, 'missingEvidence', 0, 300);
  const extraction = record(output.extraction, ['missingEvidence', 'sourceWarnings'], 'extraction');
  const extractionGaps = strings(extraction.missingEvidence, 'extraction.missingEvidence');
  const extractionWarnings = strings(extraction.sourceWarnings, 'extraction.sourceWarnings');
  same(tracedExtraction.missingEvidence,extractionGaps,'raw extraction gaps');same(tracedExtraction.sourceWarnings,extractionWarnings,'raw extraction warnings');
  const requiredGaps = [...extractionGaps, ...analysis.missingEvidence, ...analysis.items.flatMap(i => i.missingEvidence), ...calculations.filter(c => c.status === 'unavailable').map(c => `${c.metric}: ${c.reason}`), ...review.rubric.filter(r => r.verdict === 'insufficient-evidence').map(r => `${r.kind}: ${r.reason}`)];
  if (requiredGaps.some(gap => !missingEvidence.includes(gap))) fail('INVALID_RETAINED_RESULT', 'Required evidence limitations were removed');
  const sourceWarnings = strings(output.sourceWarnings, 'sourceWarnings', 0, 120);
  if ([...extractionWarnings, ...review.sourceWarnings,...adapterWarnings].some(warning => !sourceWarnings.includes(warning))) fail('INVALID_RETAINED_RESULT', 'Extraction or reviewer source warnings were removed');
  same(output.limitations, RESEARCH_LIMITATIONS, 'capability limitations');
  same(output.coverage, { factCount: facts.length, sourceCount: packet.documents.length, citedSourceCount: new Set(facts.flatMap(f => f.evidence.map(e => e.sourceId))).size, missingEvidenceCount: missingEvidence.length, uncertainFactCount: derived.quarantinedFactIds.length }, 'coverage');
  const runtime = record(output.runtime, ['engineVersion', 'providerCalls', 'maxRequestedTokens', 'primary', 'verifier', 'modelIndependence', 'execution', 'cloudReceiptRequired'], 'runtime');
  if (runtime.engineVersion !== '2.0.0-supplied-source' || runtime.providerCalls !== 3 || runtime.maxRequestedTokens !== 24000 || runtime.execution !== 'injected-provider-engine' || runtime.cloudReceiptRequired !== true) fail('INVALID_RETAINED_RESULT', 'Unsupported runtime/version claims');
  const identity = (value: unknown) => {
    const provider = record(value, ['name', 'model', 'transportCancellation'], 'provider identity');
    text(provider.name, 'provider.name', 100);
    if (provider.model !== null) text(provider.model, 'provider.model', 150);
    if (typeof provider.transportCancellation !== 'boolean') fail('INVALID_RETAINED_RESULT', 'Invalid provider cancellation capability');
    return provider;
  };
  const primary = identity(runtime.primary), verifier = identity(runtime.verifier);
  same(runtime.modelIndependence, !primary.model || !verifier.model ? 'not-established' : primary.model === verifier.model ? 'same-configured-model' : 'different-configured-models', 'model independence');
  const { outputHash, ...body } = output;
  if (outputHash !== hashValue(body)) fail('INVALID_RETAINED_RESULT', 'Result content hash mismatch');
  return raw as ResearchResult;
}
