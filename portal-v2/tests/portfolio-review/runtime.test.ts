import {asUpload} from '@/lib/finance-kernels/portfolio-review/csv';
import { expect,it,vi } from 'vitest';
import { executeReview,savedReview } from '@/lib/finance-kernels/portfolio-review/runtime';
import { SKILLS,sampleInput,type ReviewSkill } from '@/lib/finance-kernels/portfolio-review';
import { canonicalDigest } from '@/lib/engine/digest';
import { memoryStore } from './store-fixture';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
function setup(skill:ReviewSkill=SKILLS[0]){const m=memoryStore();return {...m,args:{userId:A,skill,input:sampleInput,mode:'sample' as const,idempotencyKey:'sample-request',store:m.store}};}
it.each(SKILLS)('%s saves, retries response loss and replays with one immutable record system',async skill=>{
 const m=setup(skill);const first=await executeReview(m.args);const detail=m.details.get(first.id)!;
 const saved=await savedReview(detail,A,skill);expect(saved.trial).toMatchObject({skillId:skill,mode:'sample',data:{mode:'synthetic'}});
 expect((await executeReview(m.args)).id).toBe(first.id);expect(m.records).toHaveLength(1);
 await expect(executeReview({...m.args,input:asUpload(sampleInput),mode:'upload'})).rejects.toMatchObject({status:409});
 const replay=await executeReview({...m.args,original:detail,idempotencyKey:'replay-request'});expect(replay.replayResult).toBe('identical');
 await expect(savedReview(detail,B,skill)).rejects.toMatchObject({status:404});
 await expect(savedReview(detail,A,SKILLS.find(s=>s!==skill)!)).rejects.toMatchObject({status:404});
});
it('recovers a committed response-loss write and fails closed when persistence fails',async()=>{
 const m=setup(),record=m.store.record;m.store.record=async r=>{await record(r);throw Error('response lost');};
 expect((await executeReview(m.args)).id).toBeTruthy();expect(m.records).toHaveLength(1);
 m.store.record=vi.fn().mockRejectedValue(Error('database down'));await expect(executeReview({...m.args,idempotencyKey:'other-request'})).rejects.toMatchObject({status:503});
 m.store.probeActiveVersion=async()=> '2.0.0';await expect(executeReview({...m.args,idempotencyKey:'bad-version'})).rejects.toMatchObject({status:503});
});
it.each(['engineArtifactDigest','modelVersion','inputSchemaVersion','outputSchemaVersion','versionStatus','resultDisplaySummary','sourceReferences','versionTuple','effectiveConfig'] as const)('rejects tampered %s',async field=>{
 const m=setup(),r=await executeReview(m.args),d=structuredClone(m.details.get(r.id)!);
 Object.assign(d,{[field]:field==='versionStatus'?'blocked':field==='resultDisplaySummary'?{facts:999}:field==='sourceReferences'?[]:field==='versionTuple'||field==='effectiveConfig'?{}:'tampered'});
 await expect(savedReview(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
});
it.each(['request','input','output','config','snapshots','provenance','executionManifest'] as const)('rejects changed %s hash',async field=>{
 const m=setup(),r=await executeReview(m.args),d=structuredClone(m.details.get(r.id)!);d.hashes[field]='f'.repeat(64);
 await expect(savedReview(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
});
it('recomputes artifacts even if an attacker updates the output hash',async()=>{
 const m=setup(),r=await executeReview(m.args),d=structuredClone(m.details.get(r.id)!);d.result!.outputs.facts=999;d.hashes.output=await canonicalDigest(d.result);
 await expect(savedReview(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
});
it('generic event validation also rejects tampered skill binding or summary for feedback',async()=>{
 const {recordTrialEvent}=await import('@/lib/runs/trial-events');const m=setup(),r=await executeReview(m.args);const d=m.details.get(r.id)!;const append=vi.fn();const store={getOwn:async()=>d,append};
 d.skillId='research.company-update';await expect(recordTrialEvent(store,A,r.id,{kind:'feedback',rating:'helpful'})).rejects.toMatchObject({status:404});expect(append).not.toHaveBeenCalled();
 d.skillId=SKILLS[0];d.resultDisplaySummary={facts:999};await expect(recordTrialEvent(store,A,r.id,{kind:'feedback',rating:'helpful'})).rejects.toMatchObject({status:409});expect(append).not.toHaveBeenCalled();
});

it('unreleased draft artifacts cannot be opened',async()=>{
 const m=setup(),r=await executeReview(m.args),d=m.details.get(r.id)!;d.versionStatus='draft';
 await expect(savedReview(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
});
it('recomputed review rejects an altered decision snapshot even with an updated result hash',async()=>{
 const m=setup(SKILLS[2]),r=await executeReview(m.args),d=structuredClone(m.details.get(r.id)!);
 const result=d.result as unknown as {portfolioReview:{review:{decision_snapshot:{thesis:string}}}};
 result.portfolioReview.review.decision_snapshot.thesis='Changed original thesis';d.hashes.output=await canonicalDigest(d.result);
 await expect(savedReview(d,A,SKILLS[2])).rejects.toMatchObject({status:409});
});
it('a new outcome creates a separate record while the retained original decision remains unchanged',async()=>{
 const m=setup(SKILLS[2]),r=await executeReview(m.args),prior=structuredClone(m.details.get(r.id)!);
 const input=asUpload(sampleInput);input.review.bars[5].close=100;
 const next=await executeReview({...m.args,input,mode:'upload',idempotencyKey:'new-outcome'});
 expect(next.id).not.toBe(r.id);expect(m.details.get(r.id)).toEqual(prior);
 expect((await savedReview(m.details.get(next.id)!,A,SKILLS[2])).output.review!.windows['5d'].value).toBe(0);
});
it('rejects substituted artifact inventory and retained envelopes',async()=>{
 for(const field of ['inventory','submittedInput','effectiveInput','defaultsApplied']){
 const m=setup(),r=await executeReview(m.args),d=structuredClone(m.details.get(r.id)!);
 if(field==='inventory')(d.runtimeManifest.financeTrial as {outcome:{artifactIds:string[]}}).outcome.artifactIds=['arbitrary.html'];else Object.assign(d,{[field]:{payload:'substituted'}});
 await expect(savedReview(d,A,SKILLS[0])).rejects.toMatchObject({status:409});
 }
});
