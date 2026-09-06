import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateResearchResult } from '../../src/finance-lab-v2/result';
import { hashValue } from '../../src/finance-lab-v2/evidence';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/cloud-accepted-earnings.json',import.meta.url),'utf8'));
describe('accepted real-cloud synthetic earnings snapshots, not semantic acceptance',()=>{
  it('preserves historical +10 to -5 receipts but rejects their pre-fix gaps and references under the tightened contract',()=>{
    const [baseline,edited]=fixture.results;
    for(const result of fixture.results){
      const {outputHash,...body}=result;expect(hashValue(body)).toBe(outputHash);
      expect(()=>validateResearchResult(result)).toThrow();
    }
    expect(baseline.runtime.primary.model).toBe('deepseek-chat');
    expect(baseline.runtime.verifier.model).toBe('qwen-plus');
    expect(baseline.modelTrace.responses).toHaveLength(3);
    expect(edited.modelTrace.responses).toHaveLength(3);
    expect(baseline.calculations.find((c:{metric:string})=>c.metric==='revenue:consensus_delta')?.value).toBe(10);
    expect(edited.calculations.find((c:{metric:string})=>c.metric==='revenue:consensus_delta')?.value).toBe(-5);
    expect(baseline.status).toBe('needs-human-review');expect(edited.status).toBe('needs-human-review');
  });
  it('rejects a rehashed removal of the actual reviewer trace',()=>{
    const forged=structuredClone(fixture.results[0]);forged.modelTrace.responses.pop();
    const {outputHash:_hash,...body}=forged;forged.outputHash=hashValue(body);
    expect(()=>validateResearchResult(forged)).toThrow();
  });
});
