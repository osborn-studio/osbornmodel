import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runGroundedResearch } from '../../src/finance-lab-v2/engine';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/cloud-diag1.json',import.meta.url),'utf8')) as {cases:Array<{input:{skillId:string;mode:string};expectedCode:string;expectedMessage:string;responses:string[]}>};
const earnings5=JSON.parse(readFileSync(new URL('./fixtures/cloud-earnings5.json',import.meta.url),'utf8')) as typeof fixture;
describe('captured real cloud contract regressions, synthetic data only',()=>{
  it.each([...fixture.cases,earnings5.cases[0]])('retains rejection of $input.skillId $input.mode malformed captured output',async testCase=>{
    let cursor=0;
    const primary={name:'captured-deepseek',generate:async()=>testCase.responses[cursor++]};
    const verifier={name:'not-called',generate:async()=>{throw Error('unexpected verifier')}};
    await expect(runGroundedResearch(testCase.input,{primary,verifier})).rejects.toMatchObject({code:testCase.expectedCode,message:testCase.expectedMessage});
  });
  it('rejects the unchanged earnings5 capture earlier for comparisonPeriod on consensus',async()=>{
    const testCase=earnings5.cases[1];let cursor=0;
    // Keep the recorded historical error and all source/model bytes unchanged.
    expect(testCase.expectedCode).toBe('UNDECLARED_PROSE_REFERENCE');
    expect(JSON.parse(testCase.responses[0]).facts).toContainEqual(expect.objectContaining({role:'consensus',comparisonPeriod:expect.any(String)}));
    const primary={name:'captured-deepseek',generate:async()=>testCase.responses[cursor++]};
    await expect(runGroundedResearch(testCase.input,{primary,verifier:{name:'not-called',generate:async()=>{throw Error('unexpected verifier')}}})).rejects.toMatchObject({code:'INVALID_COMPARISON_ROLE'});
    expect(cursor).toBe(1);
  });
  it('supplies explicit machine contract to prevent observed extra keys and repeated obligations',async()=>{
    const systems:string[]=[];const prompts:Record<string,unknown>[]=[];
    const testCase=fixture.cases[1];let cursor=0;
    const primary={name:'captured-deepseek',generate:async(request:{system?:string;prompt:string})=>{systems.push(request.system??'');prompts.push(JSON.parse(request.prompt));return testCase.responses[cursor++]}};
    await expect(runGroundedResearch(testCase.input,{primary,verifier:{name:'not-called',generate:async()=>''}})).rejects.toThrow();
    expect(prompts[0]).toHaveProperty('outputContract');
    expect(prompts[0]).toHaveProperty('outputContract.fieldRules.basis');
    expect(prompts[1]).toHaveProperty('outputContract.proseCitationStyle','No inline machine IDs; citations belong in typed arrays.');
    expect(prompts[1]).toHaveProperty('outputContract.exactKinds');
    expect(systems[0]).toContain('Never add note, comparisonEvidence');
    expect(systems[0]).toContain('customer_concentration');
    expect(systems[0]).toContain('Undated developments use qualitative');
    expect(systems[1]).toContain('exactly one item per kind');
  });
});
