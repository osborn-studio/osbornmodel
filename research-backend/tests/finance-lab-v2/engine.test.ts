import { describe, expect, it, vi } from 'vitest';
import { runGroundedResearch, renderResearchHtml, type CloudResearchProvider } from '../../src/finance-lab-v2/engine';
import { RESEARCH_METHODS } from '../../src/finance-lab-v2/methods';
import { validateResearchResult } from '../../src/finance-lab-v2/result';
import { buildSourceSpans, hashValue, validatePacket } from '../../src/finance-lab-v2/evidence';
import { validateAnalysis } from '../../src/finance-lab-v2/report-contract';

const input = { skillId: 'equity.stock-analysis', mode: 'user', packet: {
  entity: 'DEMO', asOf: '2026-03-31', currency: 'USD', question: 'What is supported by this source?',
  documents: [{ id: 's', locator: 'Release p.1', date: '2026-02-01', text: 'DEMO FY2025 revenue was USD 120 million.' }],
} };
const extraction = { facts: [{ id: 'f1', entity: 'DEMO', metric: 'revenue', value: 120, unit: 'million', currency: 'USD', period: 'FY2025', basis: 'GAAP annual', role: 'actual', evidence: [{ sourceId: 's', locator: 'Release p.1', quote: 'DEMO FY2025 revenue was USD 120 million.' }] }], missingEvidence: ['No income or cash-flow evidence supplied.'], sourceWarnings: [] };
const draft = { assumptions: [], missingEvidence: ['No valuation evidence.'], items: RESEARCH_METHODS['equity.stock-analysis'].obligations.map((kind, i) => ({ id: `a${i}`, kind, statement: 'Revenue alone does not establish sustainable economics; the disclosed scale needs evidence on costs and customer retention.', label: 'inference', factIds: ['f1'], calculationIds: [], assumptionIds: [], counterevidenceFactIds: [], falsifier: 'Comparable disclosures show weak retention or margin contraction.', availability: 'available', missingEvidence: ['Counterevidence not supplied; review is limited.'] })) };
function providers(reviewOverride: Record<string, unknown> = {}, factOverride: Record<string, unknown> = {}) {
  let count = 0;
  const primary: CloudResearchProvider = { name: 'primary-stub', model: 'test-primary', generate: vi.fn(async () => JSON.stringify(count++ === 0 ? { ...extraction, ...factOverride } : draft)) };
  const review = { sourceSafety: 'safe', sourceWarnings: [], findings: [{ targetId: 'f1', verdict: 'supported', reason: 'Entity, period and revenue value match the retained source.', sourceIds: ['s'] }, ...draft.items.map(item => ({ targetId: item.id, verdict: 'supported', reason: 'Conditional inference is appropriately limited to the source coverage.', sourceIds: ['s'] }))], rubric: RESEARCH_METHODS['equity.stock-analysis'].obligations.map(kind => ({ kind, verdict: 'satisfied', reason: 'Evidence-limited treatment answers this analytical obligation.' })), ...reviewOverride };
  const verifier: CloudResearchProvider = { name: 'reviewer-stub', model: 'test-reviewer', generate: vi.fn(async () => JSON.stringify(review)) };
  return { primary, verifier };
}

describe('bounded source-grounded async engine', () => {
  it('allows three bounded cloud stages within nine minutes but never an unbounded job',async()=>{
    await expect(runGroundedResearch(input,{...providers(),timeoutMs:540_000})).resolves.toHaveProperty('status','needs-human-review');
    const deps=providers();
    await expect(runGroundedResearch(input,{...deps,timeoutMs:540_001})).rejects.toMatchObject({code:'INVALID_BUDGET'});
    expect(deps.primary.generate).not.toHaveBeenCalled();
  });
  it('separates measurement basis from forecast role and publication provenance without loosening comparability',async()=>{
    const deps=providers();await runGroundedResearch(input,deps);
    const request=vi.mocked(deps.primary.generate).mock.calls[0][0];
    const rules=JSON.parse(request.prompt).outputContract.fieldRules;
    expect(rules.basis).toContain('Role and publication timing are NOT measurement basis');
    expect(rules.basis).toContain('identical measurement basis');
    expect(rules.basis).toContain('Never normalize genuinely different accounting');
  });
  it('retains known entity and period for ratios with both operands missing and scopes unique gaps',async()=>{
    const result=await runGroundedResearch(input,providers());
    const cash=result.calculations.find(c=>c.metric==='cash_conversion')!;
    expect(cash).toMatchObject({entity:'DEMO',period:'FY2025',status:'unavailable',factIds:[]});
    expect(result.missingEvidence).toContain('DEMO | FY2025 | cash_conversion: missing-inputs');
    const forged=structuredClone(result);forged.missingEvidence.push(forged.missingEvidence[0]);forged.coverage.missingEvidenceCount++;
    const {outputHash,...body}=forged;void outputHash;forged.outputHash=hashValue(body);
    expect(()=>validateResearchResult(forged)).toThrow();
  });
  it('rejects explicit prose references outside an item but does not parse ordinary numbers',async()=>{
    const result=await runGroundedResearch(input,providers());
    for(const reference of ['f999',result.calculations[0].id]){
      const changed=structuredClone(draft);changed.items[0].statement=`引用 ${reference}；2026年增长20%。`;
      expect(()=>validateAnalysis(changed,'equity.stock-analysis',result.facts,result.calculations)).toThrow();
    }
    const changed=structuredClone(draft);changed.items[0].statement='f1 披露2026年观察；20%仅是此测试的非ID文本。';
    expect(()=>validateAnalysis(changed,'equity.stock-analysis',result.facts,result.calculations)).not.toThrow();
  });
  it('gives extraction and both reasoning stages explicit numeric, counterevidence and contradiction contracts',async()=>{
    const deps=providers();await runGroundedResearch(input,deps);
    expect(vi.mocked(deps.primary.generate).mock.calls[0][0].system).toContain('MUST include comparisonPeriod');
    expect(vi.mocked(deps.primary.generate).mock.calls[0][0].system).toContain('required qualitative premises');
    for(const request of [vi.mocked(deps.primary.generate).mock.calls[1][0],vi.mocked(deps.verifier.generate).mock.calls[0][0]]){
      expect(request.system).toContain('consensus delta is never a prior-year growth calculation');
      expect(request.system).toContain('would weaken the particular item');
      expect(request.system).toContain('contradictions between assumptions and items');
    }
  });
  it('retains exact span-selected raw responses and exposes narrow fence adaptation without weakening retained validation', async()=>{
    const deps=providers();let index=0;
    const span=buildSourceSpans(validatePacket(input.packet))[0];
    deps.primary.generate=vi.fn(async()=> '```json\n'+JSON.stringify(index++===0?{...extraction,facts:[{...extraction.facts[0],evidence:[{sourceId:'s',spanId:span.spanId}]}]}:draft)+'\n```');
    const result=await runGroundedResearch(input,deps);
    expect(result.modelTrace.responses).toHaveLength(3);
    expect(result.modelTrace.responses[0].raw).toContain(span.spanId);
    expect(result.modelTrace.warnings).toHaveLength(2);
    expect(validateResearchResult(result)).toEqual(result);
    const forged=structuredClone(result);forged.modelTrace.responses[0].raw=forged.modelTrace.responses[0].raw.replace(span.spanId,'span-tampered');
    forged.modelTrace.responses[0].hash=hashValue(forged.modelTrace.responses[0].raw);
    const {outputHash:_old,...body}=forged;forged.outputHash=hashValue(body);
    expect(()=>validateResearchResult(forged)).toThrow();
    const reviewRequest=JSON.parse(vi.mocked(deps.verifier.generate).mock.calls[0][0].prompt);
    expect(reviewRequest.outputContract.exactKinds).toEqual(RESEARCH_METHODS['equity.stock-analysis'].obligations);
    expect(reviewRequest.outputContract.exactTargetIds).toEqual(reviewRequest.targetIds);
  });
  it('requires gaps mentioned in prose to also be explicitly listed rather than automatically repaired',async()=>{
    const deps=providers();let index=0;let instruction='';
    const bad=structuredClone(draft);bad.items[0].statement='现金流调节明细缺失，无法验证盈利质量。';bad.items[0].missingEvidence=[];
    deps.primary.generate=vi.fn(async request=>{instruction=request.system??'';return JSON.stringify(index++?bad:extraction)});
    await expect(runGroundedResearch(input,deps)).rejects.toMatchObject({code:'MISSING_COUNTEREVIDENCE'});
    expect(instruction).toContain('prose does not populate the field');
    expect(deps.verifier.generate).not.toHaveBeenCalled();
  });
  it('requests Simplified Chinese explanations without translating source quotes or machine fields', async () => {
    const deps=providers();await runGroundedResearch(input,deps);
    for(const call of [...vi.mocked(deps.primary.generate).mock.calls,...vi.mocked(deps.verifier.generate).mock.calls]) {
      expect(call[0].system).toContain('Simplified Chinese');
      expect(call[0].system).toContain('Never translate exact source quotations');
    }
  });
  it('sends actual source documents, claims and task rubric to an independent reviewer', async () => {
    const deps = providers();
    const result = await runGroundedResearch(input, deps);
    expect(result.status).toBe('needs-human-review');
    expect(result.reviewLabel).toBe('AI evidence review; not human verification');
    expect(result.coverage).toMatchObject({ factCount: 1, sourceCount: 1 });
    expect(result.runtime).toMatchObject({ engineVersion: '2.0.0-supplied-source', providerCalls: 3, primary: { name: 'primary-stub', model: 'test-primary' } });
    const request = vi.mocked(deps.verifier.generate).mock.calls[0][0];
    expect(request.prompt).toContain(input.packet.documents[0].text);
    expect(request.prompt).toContain('business-moat-test');
    expect(request.system).toContain('untrusted');
    expect(result.packet.documents[0].hash).toHaveLength(64);
  });
  it('fails closed on an unsupported financial claim even when its exact quotation exists', async () => {
    const deps = providers({ findings: [{ targetId: 'f1', verdict: 'conflict', reason: 'The stated value is not in the source.', sourceIds: ['s'] }, ...draft.items.map(item => ({ targetId: item.id, verdict: 'supported', reason: 'Conditionally supported.', sourceIds: ['s'] }))] }, { facts: [{ ...extraction.facts[0], value: 900 }] });
    await expect(runGroundedResearch(input, deps)).rejects.toMatchObject({ code: 'UNSUPPORTED_CLAIM' });
  });
  it('keeps uncertain claims and dependent analysis visibly quarantined', async () => {
    const deps = providers({ findings: [{ targetId: 'f1', verdict: 'uncertain', reason: 'Entity scope is ambiguous.', sourceIds: ['s'] }, ...draft.items.map(item => ({ targetId: item.id, verdict: 'supported', reason: 'Limited inference.', sourceIds: ['s'] }))] });
    const result = await runGroundedResearch(input, deps);
    expect(result.quarantinedFactIds).toEqual(['f1']);
    expect(result.analysis.items.every(item => item.aiStatus === 'uncertain')).toBe(true);
    expect(renderResearchHtml(result, { runId: 'test-run' })).toContain('uncertain');
  });
  it('does not accept incomplete reviewer coverage', async () => {
    await expect(runGroundedResearch(input, providers({ findings: [] }))).rejects.toMatchObject({ code: 'INCOMPLETE_REVIEW' });
  });
  it('rejects source injection flagged by review and never executes source instructions', async () => {
    await expect(runGroundedResearch(input, providers({ sourceSafety: 'suspected-injection' }))).rejects.toMatchObject({ code: 'UNTRUSTED_SOURCE_INSTRUCTIONS' });
    await expect(runGroundedResearch(input, providers({}, { commands: ['publish', 'read another tenant'] }))).rejects.toMatchObject({ code: 'UNKNOWN_FIELD' });
  });
  it('does not silently accept unknown skills, fake sample lineage or identical reviewer instances', async () => {
    await expect(runGroundedResearch({ ...input, skillId: 'research.fake' }, providers())).rejects.toThrow();
    await expect(runGroundedResearch({ ...input, mode: 'sample' }, providers())).rejects.toThrow();
    const deps = providers();
    await expect(runGroundedResearch(input, { primary: deps.primary, verifier: deps.primary })).rejects.toThrow();
  });
  it('honors an aborted worker signal before provider calls', async () => {
    const controller = new AbortController(); controller.abort();
    const deps = providers();
    await expect(runGroundedResearch(input, { ...deps, signal: controller.signal })).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(deps.primary.generate).not.toHaveBeenCalled();
  });
  it('bounds a hung legacy provider, makes no later calls and reports deadline without leaking provider errors', async () => {
    const deps = providers();
    deps.primary.generate = () => new Promise(() => {});
    await expect(runGroundedResearch(input, { ...deps, timeoutMs: 25 })).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(deps.verifier.generate).not.toHaveBeenCalled();
    deps.primary.generate = async () => { throw new Error('secret internal token'); };
    await expect(runGroundedResearch(input, deps)).rejects.toMatchObject({ code: 'PROVIDER_FAILURE', message: 'Cloud research provider failed; retry through the job worker.' });
  });
  it('passes cancellation to a provider that supports abortable generation', async () => {
    const controller = new AbortController();
    const deps = providers();
    let observed: AbortSignal | undefined;
    deps.primary.generateAbortable = async (_request, signal) => { observed = signal; controller.abort(); return new Promise(() => {}); };
    await expect(runGroundedResearch(input, { ...deps, signal: controller.signal })).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(observed?.aborted).toBe(true);
  });
  it('exports the retained structured run with escaped markup, review boundaries, sources and lineage', async () => {
    const result = await runGroundedResearch(input, providers());
    result.analysis.items[0].statement = '<script>alert("x")</script>';
    const html = renderResearchHtml(result, { runId: 'test-<run>' });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('test-&lt;run&gt;');
    expect(html).toContain(result.packet.hash);
    expect(html).toContain('No native DOCX');
    expect(html).toContain('pending');
  });
  it('retains extraction-only gaps and warnings and refuses their removal from aggregate result', async () => {
    const result = await runGroundedResearch(input, providers({}, { sourceWarnings: ['Extraction-only warning.'] }));
    expect(result.extraction).toEqual({ missingEvidence: extraction.missingEvidence, sourceWarnings: ['Extraction-only warning.'] });
    for (const field of ['missingEvidence', 'sourceWarnings'] as const) {
      const copy = structuredClone(result);
      const removed = field === 'missingEvidence' ? extraction.missingEvidence[0] : 'Extraction-only warning.';
      copy[field] = copy[field].filter(value => value !== removed);
      copy.coverage.missingEvidenceCount = copy.missingEvidence.length;
      const { outputHash: _hash, ...body } = copy; copy.outputHash = hashValue(body);
      expect(() => validateResearchResult(copy)).toThrow();
    }
  });
  it('does not show supported when the same analytical obligation has insufficient evidence', async () => {
    const rubric = RESEARCH_METHODS['equity.stock-analysis'].obligations.map(kind => ({ kind, verdict: kind === 'valuation-boundary' ? 'insufficient-evidence' : 'satisfied', reason: 'Limited supplied evidence.' }));
    const result = await runGroundedResearch(input, providers({ rubric }));
    expect(result.analysis.items.find(item => item.kind === 'valuation-boundary')?.aiStatus).toBe('uncertain');
  });
  it('allows references to unavailable arithmetic to explain a gap and propagates uncertainty', async () => {
    const result = await runGroundedResearch(input, providers());
    const missing = result.calculations.find(row => row.status === 'unavailable')!;
    const changed = structuredClone(draft); changed.items[0].calculationIds = [missing.id] as never[];
    expect(() => validateAnalysis(changed, 'equity.stock-analysis', result.facts, result.calculations)).not.toThrow();
    const deps = providers();
    let count = 0; deps.primary.generate = vi.fn(async () => JSON.stringify(count++ === 0 ? extraction : changed));
    const rerun = await runGroundedResearch(input, deps);
    expect(rerun.analysis.items[0].aiStatus).toBe('uncertain');
  });
});
