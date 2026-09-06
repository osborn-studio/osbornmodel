import { expect,it,vi } from 'vitest';
import { executeFacts,savedFacts } from '@/lib/finance-kernels/financial-facts/runtime';
import { SKILLS,sampleInput,type FactSkill } from '@/lib/finance-kernels/financial-facts';
import { canonicalDigest } from '@/lib/engine/digest';
import { memoryStore } from './store-fixture';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
function setup(skill:FactSkill=SKILLS[0]){const m=memoryStore();return {...m,args:{userId:A,skill,input:sampleInput,mode:'sample' as const,idempotencyKey:'sample-request',store:m.store}};}
it.each(SKILLS)('%s saves, retries response loss and replays with one immutable record system',async skill=>{
 const m=setup(skill);const first=await executeFacts(m.args);const detail=m.details.get(first.id)!;
 const saved=await savedFacts(detail,A,skill);expect(saved.trial).toMatchObject({skillId:skill,mode:'sample',data:{mode:'synthetic'}});
 expect((await executeFacts(m.args)).id).toBe(first.id);expect(m.records).toHaveLength(1);
 await expect(executeFacts({...m.args,mode:'upload'})).rejects.toMatchObject({status:409});
 const replay=await executeFacts({...m.args,original:detail,idempotencyKey:'replay-request'});expect(replay.replayResult).toBe('identical');
 await expect(savedFacts(detail,B,skill)).rejects.toMatchObject({status:404});
 await expect(savedFacts(detail,A,SKILLS.find(s=>s!==skill)!)).rejects.toMatchObject({status:404});
});
it('recovers a committed response-loss write and fails closed when persistence fails',async()=>{
 const m=setup(),record=m.store.record;m.store.record=async r=>{await record(r);throw Error('response lost');};
 expect((await executeFacts(m.args)).id).toBeTruthy();expect(m.records).toHaveLength(1);
 m.store.record=vi.fn().mockRejectedValue(Error('database down'));await expect(executeFacts({...m.args,idempotencyKey:'other-request'})).rejects.toMatchObject({status:503});
 m.store.probeActiveVersion=async()=> '2.0.0';await expect(executeFacts({...m.args,idempotencyKey:'bad-version'})).rejects.toMatchObject({status:503});
});
it.each(['engineArtifactDigest','modelVersion','inputSchemaVersion','outputSchemaVersion','versionStatus','resultDisplaySummary','sourceReferences','versionTuple','effectiveConfig'] as const)('rejects tampered %s',async field=>{
 const m=setup(),r=await executeFacts(m.args),d=structuredClone(m.details.get(r.id)!);
 Object.assign(d,{[field]:field==='versionStatus'?'blocked':field==='resultDisplaySummary'?{facts:999}:field==='sourceReferences'?[]:field==='versionTuple'||field==='effectiveConfig'?{}:'tampered'});
 await expect(savedFacts(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
});
it.each(['request','input','output','config','snapshots','provenance','executionManifest'] as const)('rejects changed %s hash',async field=>{
 const m=setup(),r=await executeFacts(m.args),d=structuredClone(m.details.get(r.id)!);d.hashes[field]='f'.repeat(64);
 await expect(savedFacts(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
});
it('recomputes artifacts even if an attacker updates the output hash',async()=>{
 const m=setup(),r=await executeFacts(m.args),d=structuredClone(m.details.get(r.id)!);d.result!.outputs.facts=999;d.hashes.output=await canonicalDigest(d.result);
 await expect(savedFacts(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
});
it('retains blocked metadata gaps in F0 failed history; requires a new corrected run',async()=>{
 const m=setup();const input=structuredClone(sampleInput);input.facts.forEach(f=>f.as_of=null);
 const r=await executeFacts({...m.args,input,mode:'upload'});expect(r.status).toBe('failed');
 const saved=await savedFacts(m.details.get(r.id)!,A,SKILLS[0]);expect(saved.trial.outcome.status).toBe('blocked');expect(saved.output.gaps.length).toBeGreaterThan(0);
 await expect(executeFacts({...m.args,input,mode:'upload',original:m.details.get(r.id)!,idempotencyKey:'blocked-replay'})).rejects.toMatchObject({status:409});
});
it('generic event validation also rejects tampered skill binding or summary for feedback',async()=>{
 const {recordTrialEvent}=await import('@/lib/runs/trial-events');const m=setup(),r=await executeFacts(m.args);const d=m.details.get(r.id)!;const append=vi.fn();const store={getOwn:async()=>d,append};
 d.skillId='research.company-update';await expect(recordTrialEvent(store,A,r.id,{kind:'feedback',rating:'helpful'})).rejects.toMatchObject({status:404});expect(append).not.toHaveBeenCalled();
 d.skillId=SKILLS[0];d.resultDisplaySummary={facts:999};await expect(recordTrialEvent(store,A,r.id,{kind:'feedback',rating:'helpful'})).rejects.toMatchObject({status:409});expect(append).not.toHaveBeenCalled();
});

it('unreleased draft artifacts cannot be opened',async()=>{
 const m=setup(),r=await executeFacts(m.args),d=m.details.get(r.id)!;d.versionStatus='draft';
 await expect(savedFacts(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
});
