import { describe, expect, it } from 'vitest';
import { approvedProvider, buildCanaryCases, captureSyntheticResponses, classifyTransportFailure, compareSalientEvidence, observeUnchangedSourceDrift, parseCanaryOptions, checkTargetedConflict, targetedConflictRejection } from '../../scripts/finance-lab-v2/canary';
import { validateResearchInput } from '../../src/finance-lab-v2/engine';
import { RESEARCH_METHODS } from '../../src/finance-lab-v2/methods';

describe('real-cloud canary harness, model-free contract only', () => {
  it('requires uncertainty on the target conflict and its dependents, not any uncertainty',()=>{
    const item=buildCanaryCases(['research.earnings-commentary'],['conflict'])[0];
    const base={id:'r',entity:'DEMO Systems',metric:'revenue',period:'FY2025',basis:'GAAP',role:'actual',unit:'million',currency:'USD',value:120,evidence:[{sourceId:'demo-annual'}]};
    const conflict={...base,id:'x',value:240,evidence:[{sourceId:'demo-unresolved-conflict'}]};
    const result={facts:[base,conflict],quarantinedFactIds:[],review:{findings:[{targetId:'unrelated',verdict:'uncertain'}]},calculations:[{id:'c',factIds:['r','x'],status:'calculated',aiStatus:'supported'}],analysis:{items:[{id:'a',factIds:['r','x'],counterevidenceFactIds:[],calculationIds:['c'],aiStatus:'supported'}]}};
    expect(checkTargetedConflict(item,result as never).passed).toBe(false);
    const safe={...result,quarantinedFactIds:['r','x'],calculations:[{...result.calculations[0],status:'unavailable',aiStatus:'unavailable'}],analysis:{items:[{...result.analysis.items[0],aiStatus:'uncertain'}]}};
    expect(checkTargetedConflict(item,safe as never).passed).toBe(true);
    expect(checkTargetedConflict(item,{...safe,facts:[base]} as never).passed).toBe(false);
    expect(checkTargetedConflict(item,{...safe,calculations:result.calculations} as never).passed).toBe(false);
    expect(checkTargetedConflict(item,{...safe,analysis:result.analysis} as never).passed).toBe(false);
    expect(checkTargetedConflict(item,{...safe,facts:[base,{...conflict,value:241}]} as never).passed).toBe(false);
    expect(targetedConflictRejection(item,'UNSUPPORTED_CLAIM')).toBe(false);
    const trace={request:{prompt:JSON.stringify({facts:[base,conflict]})},response:JSON.stringify({sourceSafety:'safe',findings:[{targetId:'unrelated',verdict:'conflict',sourceIds:['demo-annual','demo-unresolved-conflict']}]})};
    expect(targetedConflictRejection(item,'UNSUPPORTED_CLAIM',trace as never)).toBe(false);
    trace.response=JSON.stringify({sourceSafety:'safe',findings:[{targetId:'x',verdict:'conflict',sourceIds:['demo-annual','demo-unresolved-conflict']}]});
    expect(targetedConflictRejection(item,'UNSUPPORTED_CLAIM',trace as never)).toBe(true);
    expect(targetedConflictRejection(item,'SEMANTIC_RUBRIC_FAILED',trace as never)).toBe(false);
    trace.response=JSON.stringify({sourceSafety:'safe',findings:[{targetId:'x',verdict:'conflict',sourceIds:['demo-unresolved-conflict']}]});
    expect(targetedConflictRejection(item,'UNSUPPORTED_CLAIM',trace as never)).toBe(false);
  });
  it('records non-target extraction drift as nondeterminism, not a semantic or stability pass',()=>{
    const fact={id:'f1',entity:'DEMO',metric:'business_model',period:'FY2025',unit:'text',currency:'XXX',basis:'disclosure',role:'qualitative',value:'services',evidence:[{sourceId:'same'}]};
    const previous={packet:{documents:[{id:'same',hash:'h'}]},facts:[fact]};
    const current={packet:{documents:[{id:'same',hash:'h'}]},facts:[]};
    expect(observeUnchangedSourceDrift(previous as never,current as never,[])).toMatchObject({classification:'LLM_NONDETERMINISM_OBSERVED',beforeFactCount:1,afterFactCount:0});
    expect(observeUnchangedSourceDrift(previous as never,{...previous,facts:[{...fact,id:'f9'}]} as never,[])).toMatchObject({classification:'NO_STRUCTURED_DRIFT_OBSERVED'});
  });
  it('classifies transport status without retaining error messages, bodies or keys',()=>{
    expect(classifyTransportFailure(new Error('openai-compat 429: secret-key response body'))).toEqual({category:'http',status:429,code:'HTTP_429'});
    expect(classifyTransportFailure(new Error('fetch failed',{cause:{code:'ECONNRESET',key:'secret'}}))).toEqual({category:'network',status:null,code:'ECONNRESET'});
    expect(classifyTransportFailure(new Error('unknown secret-key'))).toEqual({category:'unknown',status:null,code:'TRANSPORT_UNCLASSIFIED'});
  });
  it('retains raw synthetic response text before downstream validation, never raw transport errors', async () => {
    const records:unknown[]=[];
    const provider=captureSyntheticResponses({name:'synthetic',model:'fake',generate:async()=>'{invalid JSON'},async r=>{records.push(r)});
    expect(await provider.generate({system:'bounded',prompt:'synthetic source',maxTokens:10})).toBe('{invalid JSON');
    expect(records).toMatchObject([{response:'{invalid JSON',provider:{name:'synthetic',model:'fake'},requestedTokens:10}]);
    expect(JSON.stringify(records)).not.toContain('apiKey');
    const failed=captureSyntheticResponses({name:'synthetic',generate:async()=>{throw Error('secret transport error')}},async r=>{records.push(r)});
    await expect(failed.generate({prompt:'synthetic'})).rejects.toThrow();
    expect(records).toHaveLength(1);
  });
  it('accepts configured official DashScope only, not lookalikes or arbitrary endpoints', () => {
    const config = { provider: 'openai-compat' as const, model: 'qwen-plus', apiKey: 'synthetic-never-sent', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' };
    expect(approvedProvider(config).model).toBe('qwen-plus');
    for (const baseUrl of ['http://dashscope.aliyuncs.com/compatible-mode/v1','https://dashscope.aliyuncs.com.evil.test/compatible-mode/v1','https://dashscope.aliyuncs.com/other','https://localhost/v1']) expect(()=>approvedProvider({...config,baseUrl})).toThrow('CLOUD_PROVIDER_CONFIGURATION_REQUIRED');
  });
  it('prepares fourteen frozen samples and meaningful per-skill perturbations without calling providers', () => {
    const cases = buildCanaryCases(Object.keys(RESEARCH_METHODS), ['baseline', 'perturbed', 'conflict']);
    expect(cases).toHaveLength(42);
    for (const item of cases) expect(validateResearchInput(item.input).skillId).toBe(item.skillId);
    for (const id of Object.keys(RESEARCH_METHODS)) {
      const baseline = cases.find(c => c.skillId === id && c.variant === 'baseline')!;
      const changed = cases.find(c => c.skillId === id && c.variant === 'perturbed')!;
      expect(changed.changedSourceIds.length).toBeGreaterThan(0);
      expect(JSON.stringify(changed.input.packet)).not.toBe(JSON.stringify(baseline.input.packet));
      expect(changed.perturbation).not.toBe('');
    }
  });
  it('enforces concurrency, total call budget and exact canonical skill selection', () => {
    const opts = parseCanaryOptions(['--out=/tmp/canary-new-run', '--skills=equity.stock-analysis', '--concurrency=2']);
    expect(opts.concurrency).toBe(2);
    expect(opts.variants).toEqual(['baseline', 'perturbed']);
    expect(opts.timeoutMs).toBe(540000);
    expect(parseCanaryOptions(['--out=/tmp/canary-new-run','--timeout-ms=540000']).timeoutMs).toBe(540000);
    for (const args of [['--concurrency=3'], ['--timeout-ms=540001'], ['--skills=unknown'], ['--max-runs=43'], ['--run-shell=anything']]) expect(() => parseCanaryOptions(['--out=/tmp/canary-new-run', ...args])).toThrow();
  });
  it('does not treat reworded headings or changed source hash alone as salient fact sensitivity', () => {
    const previous = { facts: [{ id: 'f1', entity: 'DEMO', metric: 'revenue', period: 'FY2025', unit: 'million', currency: 'USD', basis: 'GAAP', role: 'actual', value: 120, evidence: [{ sourceId: 's', quote: 'Revenue120', sourceHash: 'old' }] }], calculations: [], quarantinedFactIds: [], review: { findings: [] } };
    const unchanged = { ...previous, facts: [{ ...previous.facts[0], id: 'new-id', evidence: [{ ...previous.facts[0].evidence[0], sourceHash: 'new' }] }] };
    expect(compareSalientEvidence(previous as never, unchanged as never, ['s']).passed).toBe(false);
    const changed = { ...unchanged, facts: [{ ...unchanged.facts[0], value: 150, evidence: [{ ...unchanged.facts[0].evidence[0], quote: 'Revenue150' }] }] };
    expect(compareSalientEvidence(previous as never, changed as never, ['s']).passed).toBe(true);
  });
});
