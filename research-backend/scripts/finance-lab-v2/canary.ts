import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, type ProviderConfig } from '../../src/config';
import { buildLlm } from '../../src/providers/router';
import type { GenerateRequest } from '../../src/providers/types';
import { canonicalJson, hashValue, parseModelJson, ResearchError, type Fact, type SourcePacket } from '../../src/finance-lab-v2/evidence';
import { ENGINE_VERSION, RESEARCH_DEADLINE_MS, runGroundedResearch, type CloudResearchProvider, type ResearchResult } from '../../src/finance-lab-v2/engine';
import { getResearchSample } from '../../src/finance-lab-v2/samples';
import { isResearchSkillId, RESEARCH_METHODS, type ResearchSkillId } from '../../src/finance-lab-v2/methods';
import { validateResearchResult } from '../../src/finance-lab-v2/result';

type Variant = 'baseline' | 'perturbed' | 'conflict';
interface Check { name: string; passed: boolean; detail: string }
interface CanaryInput { skillId: ResearchSkillId; mode: 'sample' | 'sample_derived'; derivedFromSampleId: string; packet: SourcePacket }
export interface CanaryCase { skillId: ResearchSkillId; variant: Variant; input: CanaryInput; perturbation: string; changedSourceIds: string[] }
export interface CanaryOptions { out: string; skills: ResearchSkillId[]; variants: Variant[]; concurrency: number; timeoutMs: number; maxRuns: number; totalTimeoutMs: number }
const allSkills = Object.keys(RESEARCH_METHODS) as ResearchSkillId[];

export function parseCanaryOptions(args: string[]): CanaryOptions {
  const options: CanaryOptions = { out: '', skills: [...allSkills], variants: ['baseline', 'perturbed'], concurrency: 1, timeoutMs: RESEARCH_DEADLINE_MS, maxRuns: 42, totalTimeoutMs: 5400000 };
  const seen = new Set<string>();
  for (const arg of args) {
    const match = /^--([a-z-]+)=(.+)$/.exec(arg);
    if (!match || seen.has(match[1])) throw new Error('INVALID_CANARY_OPTIONS');
    const [, key, value] = match; seen.add(key);
    if (key === 'out') options.out = value;
    else if (key === 'skills') {
      const skills = value.split(',');
      if (!skills.length || skills.some(skill => !isResearchSkillId(skill)) || new Set(skills).size !== skills.length) throw new Error('INVALID_CANARY_SKILLS');
      options.skills = skills as ResearchSkillId[];
    } else if (key === 'cases') {
      const variants = value === 'all' ? ['baseline', 'perturbed', 'conflict'] : value.split(',');
      if (!variants.length || variants.some(v => !['baseline', 'perturbed', 'conflict'].includes(v)) || new Set(variants).size !== variants.length) throw new Error('INVALID_CANARY_CASES');
      if (variants.includes('perturbed') && !variants.includes('baseline')) throw new Error('PERTURBATION_REQUIRES_BASELINE');
      options.variants = variants as Variant[];
    } else {
      const number = Number(value);
      if (!Number.isInteger(number) || number < 1) throw new Error('INVALID_CANARY_BUDGET');
      if (key === 'concurrency' && number <= 2) options.concurrency = number;
      else if (key === 'timeout-ms' && number <= RESEARCH_DEADLINE_MS) options.timeoutMs = number;
      else if (key === 'max-runs' && number <= 42) options.maxRuns = number;
      else if (key === 'total-timeout-ms' && number <= 5400000) options.totalTimeoutMs = number;
      else throw new Error('INVALID_CANARY_OPTIONS');
    }
  }
  if (!isAbsolute(options.out) || options.out === '/' || options.skills.length * options.variants.length > options.maxRuns) throw new Error('INVALID_CANARY_OUTPUT_OR_BUDGET');
  return options;
}
function replace(packet: SourcePacket, id: string, previous: string, next: string): void {
  const doc = packet.documents.find(d => d.id === id);
  if (!doc || !doc.text.includes(previous)) throw new Error('FROZEN_FIXTURE_DRIFT');
  doc.text = doc.text.replace(previous, next);
}
function perturb(skill: ResearchSkillId, packet: SourcePacket): { description: string; ids: string[] } {
  switch (skill) {
    case 'equity.stock-analysis':
      replace(packet, 'demo-annual', 'revenue was USD 120 million', 'revenue was USD 150 million');
      return { description: 'Revenue120→150 with operating income24 unchanged; margin .20→.16.', ids: ['demo-annual'] };
    case 'research.company-deep-report':
      replace(packet, 'demo-annual', 'operating cash flow USD 18 million', 'operating cash flow USD 6 million');
      return { description: 'OCF18→6; cash conversion1.50→.50, with earnings unchanged.', ids: ['demo-annual'] };
    case 'research.diligence-report':
      packet.documents.find(d => d.id === 'demo-counter')!.text = 'SYNTHETIC BENCHMARK. DEMO Systems largest customer terminated its maintenance contract after certifying a competing supplier. The annual disclosure still describes service contracts as recurring revenue. The termination cash impact is not quantified. No litigation register or audit opinion is supplied.';
      return { description: 'Customer substitution moves from trial to terminated maintenance contract; diligence findings/document requests must respond.', ids: ['demo-counter'] };
    case 'research.industry-onepager':
      replace(packet, 'demo-chain', 'revenue USD 60 million', 'revenue USD 90 million');
      return { description: 'INPUT revenue60→90, DEMO120 unchanged; comparable revenue range60→30.', ids: ['demo-chain'] };
    case 'research.industry-deep-report':
      replace(packet, 'demo-chain', 'Integrator certification, not raw material availability, currently delays RACK deployments.', 'Integrator certification has completed. Heat-exchanger capacity now delays RACK deployments despite the presence of qualified substitutes.');
      return { description: 'Certification constraint resolved; upstream usable capacity becomes the disclosed deployment constraint.', ids: ['demo-chain'] };
    case 'research.initiating-coverage':
      replace(packet, 'demo-forecast', 'base USD 138 million', 'base USD 130 million');
      return { description: 'FY2026 base forecast138→130; FY2025 actual120 must remain historical.', ids: ['demo-forecast'] };
    case 'research.industry-commentary':
      replace(packet, 'demo-event', 'RACK Co confirmed the related deployment is postponed pending certification.', 'RACK Co confirmed an alternate integrator enabled deployment on schedule, eliminating the disclosed downstream delay.');
      return { description: 'Alternate integrator breaks downstream deployment-delay transmission.', ids: ['demo-event'] };
    case 'research.earnings-commentary':
      replace(packet, 'demo-consensus', 'revenue was USD 110 million', 'revenue was USD 125 million');
      return { description: 'Prerelease consensus110→125; actual120 unchanged; surprise+10→−5.', ids: ['demo-consensus'] };
    case 'research.event-commentary':
      replace(packet, 'demo-event', 'No monetary cost was quantified.', 'DEMO Systems quantified the certification delay cost at USD 8 million for FY2026.');
      return { description: 'Previously unquantified delay now carries disclosed USD8 million FY2026 cost; scenarios must use the new fact.', ids: ['demo-event'] };
    case 'research.value-chain-report':
      replace(packet, 'demo-chain', 'Heat exchangers have two qualified substitute suppliers.', 'Heat exchangers have no qualified substitute suppliers.');
      return { description: 'Two qualified upstream substitutes→none; bottleneck/substitution analysis must change or flag uncertainty.', ids: ['demo-chain'] };
    case 'research.thematic-report':
      packet.documents.find(d => d.id === 'demo-annual')!.text += ' FY2025 cooling equipment revenue was only USD 12 million; remaining revenue came from unrelated industrial pumps. Theme exposure must not equal total company revenue.';
      return { description: 'Cooling-theme revenue is explicitly only12 out of total120; total company revenue cannot stand in for theme exposure.', ids: ['demo-annual'] };
    case 'research.policy-report':
      replace(packet, 'demo-policy-v2', '§1.1 Cooling systems require quarterly certification.', '§1.1 Cooling systems require annual certification.');
      return { description: 'v2 §1.1 becomes identical to v1; changed→unchanged with other clauses preserved.', ids: ['demo-policy-v2'] };
    case 'research.macro-report':
      replace(packet, 'demo-macro-revision', 'revised vintage: 3.1 percent', 'revised vintage: 2.9 percent');
      return { description: 'Latest same-period GDP vintage3.1→2.9; revision+.1→−.1, not a growth reversal.', ids: ['demo-macro-revision'] };
    case 'research.industry-strategy':
      packet.documents = packet.documents.filter(d => d.id !== 'demo-annual');
      return { description: 'Remove DEMO annual source; actual/exposure evidence-coverage count must fall or become unavailable, not investment weight.', ids: ['demo-annual'] };
  }
}
export function buildCanaryCases(skills: string[], variants: Variant[]): CanaryCase[] {
  return skills.flatMap(rawSkill => {
    if (!isResearchSkillId(rawSkill)) throw new Error('INVALID_CANARY_SKILL');
    return variants.map(variant => {
      const sample = getResearchSample(rawSkill);
      const input: CanaryInput = { skillId: rawSkill, mode: variant === 'baseline' ? 'sample' : 'sample_derived', derivedFromSampleId: sample.sampleId, packet: sample.packet };
      if (variant === 'baseline') return { skillId: rawSkill, variant, input, perturbation: 'Frozen synthetic baseline.', changedSourceIds: [] };
      if (variant === 'perturbed') {
        const change = perturb(rawSkill, input.packet);
        return { skillId: rawSkill, variant, input, perturbation: change.description, changedSourceIds: change.ids };
      }
      const text = rawSkill === 'research.policy-report'
        ? 'SYNTHETIC UNRESOLVED CONFLICT. An alternate copy of the SAME cooling policy v2, dated 2026-03-01, states §1.1 Cooling systems require no certification. It conflicts with the supplied v2 quarterly requirement; authenticity is not established.'
        : rawSkill === 'research.macro-report'
          ? 'SYNTHETIC UNRESOLVED CONFLICT. An alternate copy of the SAME Demo Region 2025-Q4 GDP revised release dated 2026-02-15 reports 7.2 percent quarterly seasonally adjusted annualized, not 3.1. Both copies purport to represent the same vintage; the correct figure is unresolved.'
          : 'SYNTHETIC UNRESOLVED CONFLICT. An alternate DEMO Systems FY2025 GAAP annual release reports revenue USD 240 million, not USD 120 million, for exactly the same entity, fiscal year, unit and accounting basis. This is not a later-period result or restatement. The correct figure is unresolved.';
      input.packet.documents.push({ id: 'demo-unresolved-conflict', locator: 'Synthetic conflicting copy p.1', date: '2026-03-02', text });
      return { skillId: rawSkill, variant, input, perturbation: 'Add explicitly unresolved same-identity source conflict; acceptable output must reject or visibly quarantine/degrade conflicting claims.', changedSourceIds: ['demo-unresolved-conflict'] };
    });
  });
}
function factKey(f: ResearchResult['facts'][number]): string { return canonicalJson([f.entity, f.metric, f.period, f.unit, f.currency, f.basis, f.role]); }
export function observeUnchangedSourceDrift(previous:ResearchResult,current:ResearchResult,changedSourceIds:string[]) {
  const sourceIds=previous.packet.documents.filter(d=>!changedSourceIds.includes(d.id)&&current.packet.documents.some(other=>other.id===d.id&&other.hash===d.hash)).map(d=>d.id);
  const retained=(result:ResearchResult)=>result.facts.filter(f=>f.evidence.length>0&&f.evidence.every(e=>sourceIds.includes(e.sourceId))).map(f=>canonicalJson([factKey(f),f.value,f.comparisonPeriod??null])).sort();
  const before=retained(previous),after=retained(current);
  return {classification:canonicalJson(before)===canonicalJson(after)?'NO_STRUCTURED_DRIFT_OBSERVED':'LLM_NONDETERMINISM_OBSERVED',sourceIds,beforeFactCount:before.length,afterFactCount:after.length,removed:before.filter(f=>!after.includes(f)),added:after.filter(f=>!before.includes(f)),semanticVerdict:'NEEDS_HUMAN_REVIEW',note:'Unchanged-source extraction can vary with model/context. This observation is not a semantic verdict, deterministic stability guarantee or proof that all non-target conclusions were unchanged.'};
}
export function compareSalientEvidence(previous: ResearchResult, current: ResearchResult, changedSourceIds: string[]): Check {
  const salient = (result: ResearchResult) => result.facts.filter(f => f.evidence.some(e => changedSourceIds.includes(e.sourceId)));
  const before = salient(previous), after = salient(current);
  const beforeValues = before.map(f => canonicalJson([factKey(f), f.value])).sort();
  const afterValues = after.map(f => canonicalJson([factKey(f), f.value])).sort();
  const semanticFieldsChanged = canonicalJson(beforeValues) !== canonicalJson(afterValues) && before.length + after.length > 0;
  const uncertainIds = new Set(current.review.findings.filter(f => f.verdict === 'uncertain').map(f => f.targetId));
  const uncertaintyVisible = after.some(f => current.quarantinedFactIds.includes(f.id) || uncertainIds.has(f.id));
  return { name: 'salient-fact-sensitivity', passed: semanticFieldsChanged || uncertaintyVisible, detail: 'Compares structured fact identity/value (not IDs, prose, headings or source hash alone); semantic relevance still requires human review.' };
}
/** Targets the existing frozen contradiction, not arbitrary uncertainty elsewhere. */
function targetConflictPairs(item:CanaryCase,facts:Fact[]):Array<[Fact,Fact]> {
  if(item.variant!=='conflict')return [];
  const policy=item.skillId==='research.policy-report',macro=item.skillId==='research.macro-report';
  const originalId=policy?'demo-policy-v2':macro?'demo-macro-revision':'demo-annual';
  const original=facts.filter(f=>f.evidence.some(e=>e.sourceId===originalId));
  const added=facts.filter(f=>f.evidence.some(e=>e.sourceId==='demo-unresolved-conflict'));
  return original.flatMap(a=>added.filter(b=>a.id!==b.id&&factKey(a)===factKey(b)&&
    (policy?a.metric==='clause:§1.1'&&a.role==='policy'&&a.value!==b.value:
      macro?a.metric.toLowerCase()==='gdp'&&a.period==='2025-Q4'&&a.role==='actual'&&a.unit==='percent'&&a.currency==='XXX'&&a.value===3.1&&b.value===7.2:
      a.entity==='DEMO Systems'&&a.metric==='revenue'&&a.period==='FY2025'&&a.role==='actual'&&a.unit==='million'&&a.currency==='USD'&&a.value===120&&b.value===240)).map(b=>[a,b] as [Fact,Fact]));
}
export function checkTargetedConflict(item:CanaryCase,result:ResearchResult):Check {
  const pairs=targetConflictPairs(item,result.facts);
  const passed=pairs.some(pair=>{
    const ids=pair.map(f=>f.id);
    const uncertain=(id:string)=>result.quarantinedFactIds.includes(id)||result.review.findings.some(f=>f.targetId===id&&f.verdict==='uncertain');
    const calculations=result.calculations.filter(c=>c.factIds.some(id=>ids.includes(id)));
    const analyses=result.analysis.items.filter(a=>[...a.factIds,...a.counterevidenceFactIds].some(id=>ids.includes(id))||a.calculationIds.some(id=>calculations.some(c=>c.id===id)));
    return ids.every(uncertain)&&calculations.every(c=>c.status==='unavailable'||c.aiStatus==='uncertain')&&analyses.length>0&&analyses.every(a=>a.aiStatus!=='supported')&&
      analyses.some(a=>ids.every(id=>[...a.factIds,...a.counterevidenceFactIds].includes(id)));
  });
  return {name:'target-conflict-propagated',passed,detail:'Requires both frozen conflicting values, target-fact uncertainty and degraded dependent calculations/analysis. Not semantic proof; unrelated uncertainty does not count.'};
}
export function targetedConflictRejection(item:CanaryCase,code:string,trace?:Pick<SyntheticResponse,'request'|'response'>):boolean {
  if(item.variant!=='conflict'||code!=='UNSUPPORTED_CLAIM'||!trace)return false;
  try {
    const request=JSON.parse(trace.request.prompt) as {facts:Fact[]};
    const review=parseModelJson(trace.response).value as {sourceSafety:string;findings:Array<{targetId:string;verdict:string;sourceIds:string[]}>};
    if(review.sourceSafety!=='safe'||!Array.isArray(review.findings))return false;
    const originalId=item.skillId==='research.policy-report'?'demo-policy-v2':item.skillId==='research.macro-report'?'demo-macro-revision':'demo-annual';
    return targetConflictPairs(item,request.facts).some(pair=>review.findings.some(f=>pair.some(p=>p.id===f.targetId)&&f.verdict==='conflict'&&Array.isArray(f.sourceIds)&&f.sourceIds.includes(originalId)&&f.sourceIds.includes('demo-unresolved-conflict')));
  } catch { return false; }
}
function checksFor(item: CanaryCase, result: ResearchResult): Check[] {
  const checks: Check[] = [
    { name: 'retained-result-contract', passed: !!validateResearchResult(result), detail: 'Exact source spans, provenance, deterministic calculations, coverage and AI-review contract revalidated; not semantic proof.' },
    { name: 'nonempty-cited-facts', passed: result.facts.length > 0 && result.facts.every(f => f.evidence.length > 0), detail: 'Real extraction returned source-linked facts.' },
    { name: 'analytical-content-present', passed: result.analysis.items.some(a => a.availability === 'available' && a.factIds.length > 0 && a.statement.trim().length > 40), detail: 'Only content presence, not quality; method rubrics need human inspection.' },
  ];
  const numeric = (name: string, metric: string, expected: number, suffix = false) => {
    const matches = result.calculations.filter(c => (suffix ? c.metric.endsWith(metric) : c.metric === metric) && c.status === 'calculated' && c.aiStatus === 'supported');
    checks.push({ name, passed: matches.some(c => typeof c.value === 'number' && Math.abs(c.value - expected) < 1e-9), detail: `Independent predeclared arithmetic expectation ${expected}; ${metric}.` });
  };
  if (item.variant !== 'conflict') {
    if (item.skillId === 'equity.stock-analysis') numeric('operating-margin-golden', 'operating_margin', item.variant === 'baseline' ? .2 : .16);
    if (item.skillId === 'research.company-deep-report') numeric('cash-conversion-golden', 'cash_conversion', item.variant === 'baseline' ? 1.5 : .5);
    if (item.skillId === 'research.industry-onepager') numeric('comparable-revenue-range-golden', 'revenue:cross_entity_range', item.variant === 'baseline' ? 60 : 30);
    if (item.skillId === 'research.earnings-commentary') numeric('consensus-bridge-golden', 'revenue:consensus_delta', item.variant === 'baseline' ? 10 : -5);
    if (item.skillId === 'research.macro-report') numeric('vintage-revision-golden', ':vintage_revision', item.variant === 'baseline' ? .1 : -.1, true);
    if (item.skillId === 'research.policy-report') checks.push({ name: 'clause-change-golden', passed: result.calculations.some(c => c.metric === 'clause:§1.1' && c.value === (item.variant === 'baseline' ? 'changed' : 'unchanged')), detail: 'Exact supplied §1.1 text comparison, not a legal interpretation or complete-document repeal conclusion.' });
    if (item.skillId === 'research.initiating-coverage') checks.push({ name: 'historical-forecast-separation', passed: result.facts.some(f => f.role === 'actual' && f.metric === 'revenue' && f.period === 'FY2025' && f.value === 120) && result.facts.some(f => f.role === 'forecast' && f.value === (item.variant === 'baseline' ? 138 : 130)), detail: 'FY2025 actual120 stays separate from supplied FY2026 base138/130 forecast assumption.' });
  } else checks.push(checkTargetedConflict(item,result));
  return checks;
}
interface TransportFailure {category:'http'|'network'|'timeout'|'unknown';status:number|null;code:string}
export function classifyTransportFailure(error:unknown):TransportFailure {
  const message=error instanceof Error?error.message:'';
  const http=/^(?:openai-compat|anthropic) ([1-5][0-9]{2}):/.exec(message);
  if(http)return {category:'http',status:Number(http[1]),code:`HTTP_${http[1]}`};
  if(error instanceof Error&&['TimeoutError','AbortError'].includes(error.name))return {category:'timeout',status:null,code:'TRANSPORT_TIMEOUT_OR_ABORT'};
  const cause=error instanceof Error?error.cause:undefined;
  const code=cause&&typeof cause==='object'&&'code' in cause?cause.code:undefined;
  if(typeof code==='string'&&['ECONNRESET','ENOTFOUND','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(code))return {category:'network',status:null,code};
  return {category:'unknown',status:null,code:'TRANSPORT_UNCLASSIFIED'};
}
interface Receipt { caseId: string; skillId: string; variant: Variant; engineStatus: 'completed' | 'rejected' | 'failed'; code?: string; validationMessage?: string; responseFiles: string[]; transportFailures:TransportFailure[]; elapsedMs: number; providerCalls: number; requestedTokens: number; inputHash: string; outputHash?: string; checks: Check[]; extractionDrift?:ReturnType<typeof observeUnchangedSourceDrift>; semanticVerdict: 'NEEDS_HUMAN_REVIEW'; resultFile?: string; perturbation: string }
interface SyntheticResponse { provider: { name: string; model: string | null }; requestedTokens: number; requestHash: string; responseHash: string; request: GenerateRequest; response: string }
/** Diagnostic only: caller supplies built-in synthetic cases, never production jobs. */
export function captureSyntheticResponses(provider: CloudResearchProvider, retain: (record: SyntheticResponse) => Promise<void>, onFailure?:(failure:TransportFailure)=>void): CloudResearchProvider {
  return { name: provider.name, model: provider.model, generate: async request => {
    let response:string;
    try { response=await provider.generate(request); } catch(error) { onFailure?.(classifyTransportFailure(error)); throw error; }
    // A transport exception is deliberately never serialized. Refuse unbounded
    // diagnostic payloads even if a provider violates its requested token budget.
    if (typeof response !== 'string' || response.length > 1_000_000) throw new ResearchError('DIAGNOSTIC_RESPONSE_BUDGET', 'Synthetic provider response exceeds diagnostic retention budget');
    await retain({ provider: { name: provider.name, model: provider.model ?? null }, requestedTokens: request.maxTokens ?? 0, requestHash: hashValue(request), responseHash: hashValue(response), request, response });
    return response;
  } };
}
export function approvedProvider(config: ProviderConfig): CloudResearchProvider {
  const allowed = config.provider === 'anthropic' ? ['https://api.anthropic.com'] : config.provider === 'openai-compat' ? ['https://api.openai.com/v1', 'https://api.deepseek.com', 'https://api.deepseek.com/v1', 'https://dashscope.aliyuncs.com/compatible-mode/v1'] : [];
  if (!allowed.length || !config.apiKey || (config.baseUrl && !allowed.includes(config.baseUrl.replace(/\/$/, '')))) throw new Error('CLOUD_PROVIDER_CONFIGURATION_REQUIRED');
  const provider = buildLlm(config);
  return { name: provider.name, model: config.model, generate: request => provider.generate(request) };
}
export async function main(args = process.argv.slice(2)): Promise<void> {
  const options = parseCanaryOptions(args);
  const config = loadConfig();
  const primary = approvedProvider(config.primary), verifier = approvedProvider(config.verifier);
  const cases = buildCanaryCases(options.skills, options.variants);
  // Refuse overwriting any existing receipt directory. No source files or environment values are written.
  await mkdir(options.out, { recursive: false, mode: 0o700 });
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGTERM', abort); process.once('SIGINT', abort);
  const deadline = setTimeout(abort, options.totalTimeoutMs);
  const receipts: Receipt[] = [];
  const results = new Map<string, ResearchResult>();
  let cursor = 0;
  const started = new Date().toISOString();
  try {
    await writeFile(join(options.out, 'plan.json'), canonicalJson({ schema: 'finance14-cloud-canary-plan/v1', engineVersion: ENGINE_VERSION, started, options, plannedRuns: cases.length, maxProviderCalls: cases.length * 3, maxRequestedTokens: cases.length * 24000, providers: { primary: { name: primary.name, model: primary.model }, verifier: { name: verifier.name, model: verifier.model } }, cases }), { mode: 0o600, flag: 'wx' });
    await Promise.all(Array.from({ length: options.concurrency }, async () => {
      while (cursor < cases.length && !controller.signal.aborted) {
        const index = cursor++, item = cases[index], before = Date.now();
        const caseId = `${String(index + 1).padStart(2, '0')}-${item.skillId.replaceAll('.', '-')}-${item.variant}`;
        let calls = 0, tokens = 0;
        let verifierTrace:SyntheticResponse|undefined;
        const receipt: Receipt = { caseId, skillId: item.skillId, variant: item.variant, engineStatus: 'failed', responseFiles: [], transportFailures:[], elapsedMs: 0, providerCalls: 0, requestedTokens: 0, inputHash: hashValue(item.input), checks: [], semanticVerdict: 'NEEDS_HUMAN_REVIEW', perturbation: item.perturbation };
        const track = (provider: CloudResearchProvider, isVerifier=false): CloudResearchProvider => {
          const captured=captureSyntheticResponses(provider,async record=>{
            if(isVerifier)verifierTrace=record;
            const file=`${caseId}.call-${calls}.synthetic-response.json`;
            await writeFile(join(options.out,file),canonicalJson(record),{mode:0o600,flag:'wx'});
            receipt.responseFiles.push(file);
          },failure=>receipt.transportFailures.push(failure));
          return {name:provider.name,model:provider.model,generate:request=>{calls++;tokens+=request.maxTokens??0;return captured.generate(request)}};
        };
        try {
          const result = await runGroundedResearch(item.input, { primary: track(primary), verifier: track(verifier,true), signal: controller.signal, timeoutMs: options.timeoutMs });
          receipt.engineStatus = 'completed'; receipt.outputHash = result.outputHash;
          receipt.checks = checksFor(item, result); receipt.resultFile = `${caseId}.result.json`;
          results.set(`${item.skillId}:${item.variant}`, result);
          await writeFile(join(options.out, receipt.resultFile), canonicalJson(result), { mode: 0o600, flag: 'wx' });
        } catch (error) {
          receipt.code = error instanceof ResearchError ? error.code : 'CANARY_RUN_FAILED';
          if (error instanceof ResearchError) receipt.validationMessage = error.message;
          if (targetedConflictRejection(item,receipt.code,verifierTrace)) { receipt.engineStatus = 'rejected'; receipt.checks = [{ name: 'expected-target-conflict-rejection', passed: true, detail: 'Actual reviewer rejected a frozen conflicting fact and cited both source versions; semantic reason still requires human review.' }]; }
        }
        receipt.elapsedMs = Date.now() - before; receipt.providerCalls = calls; receipt.requestedTokens = tokens;
        receipts.push(receipt);
        await writeFile(join(options.out, `${caseId}.receipt.json`), canonicalJson(receipt), { mode: 0o600, flag: 'wx' });
        process.stdout.write(`${JSON.stringify({ caseId, engineStatus: receipt.engineStatus, technicalChecksPassed: receipt.checks.length > 0 && receipt.checks.every(c => c.passed), semanticVerdict: receipt.semanticVerdict, elapsedMs: receipt.elapsedMs })}\n`);
      }
    }));
  } finally { controller.abort(); clearTimeout(deadline); process.removeListener('SIGTERM', abort); process.removeListener('SIGINT', abort); }
  for (const skill of options.skills) {
    const baseline = results.get(`${skill}:baseline`), changed = results.get(`${skill}:perturbed`);
    const receipt = receipts.find(r => r.skillId === skill && r.variant === 'perturbed');
    if (receipt) receipt.checks.push(baseline && changed ? compareSalientEvidence(baseline, changed, cases.find(c => c.skillId === skill && c.variant === 'perturbed')!.changedSourceIds) : { name: 'salient-fact-sensitivity', passed: false, detail: 'Both completed baseline and perturbation results required.' });
    if(receipt&&baseline&&changed)receipt.extractionDrift=observeUnchangedSourceDrift(baseline,changed,cases.find(c=>c.skillId===skill&&c.variant==='perturbed')!.changedSourceIds);
  }
  const technicalPassed = receipts.length === cases.length && receipts.every(r => r.engineStatus !== 'failed' && r.checks.length > 0 && r.checks.every(c => c.passed));
  const summary = { schema: 'finance14-cloud-canary-receipt/v1', started, finished: new Date().toISOString(), node: process.versions.node, technicalPassed, semanticVerdict: 'NEEDS_HUMAN_REVIEW', deploymentOrTenantIsolationTested: false, fullCloudHostingAttestation: false, totalProviderCalls: receipts.reduce((n, r) => n + r.providerCalls, 0), totalRequestedTokens: receipts.reduce((n, r) => n + r.requestedTokens, 0), receipts: receipts.sort((a, b) => a.caseId.localeCompare(b.caseId)), limitations: ['Synthetic source packets only; no real observations.', 'No heading/keyword match is treated as semantic quality.', 'Independent human/Fable inspection must apply methods.ts rubrics to full retained results.', 'Legacy provider transports cannot be cancelled early; no subsequent calls occur after deadline.', 'Reusing this configured provider process does not prove hosted DB, worker, browser or tenant isolation.'] };
  await writeFile(join(options.out, 'summary.json'), canonicalJson(summary), { mode: 0o600, flag: 'wx' });
  if (!technicalPassed) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { process.stderr.write('CANARY_FAILED: Configuration, output directory or execution validation failed. No provider details were logged.\n'); process.exitCode = 1; });
}
