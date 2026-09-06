import {expect,it,vi} from 'vitest';
import {canonicalDigest} from '@/lib/engine/digest';
import {executeDemo,executeUpdate,savedUpdate,resolveBaseline} from '@/lib/finance-kernels/company-update/runtime';
import {memoryStore} from './store-fixture';
const userId='11111111-1111-4111-8111-111111111111';
async function setup(){const m=memoryStore();const getOwn=async(user:string,id:string)=>{const r=m.details.get(id);return r?.userId===user?r:null;};const args={userId,store:m.store,getOwn,idempotencyKey:'sample-key'};const run=await executeDemo(args);const detail=m.details.get(run.id)!;return {...m,args,run,detail,saved:await savedUpdate(detail,userId,getOwn)};}
it('two-step demo, immutable baseline digest, prior-update baseline, deterministic replay',async()=>{
 const m=await setup();expect(m.records).toHaveLength(2);const b=m.saved.input.baseline;expect(b.snapshotDigest).toBe(await canonicalDigest(b.snapshot));expect(b.runId).toBe(m.saved.input.baselineRunId);
 const current=structuredClone(m.saved.input.current);current.version_id='v2';current.as_of='2026-09-03';current.metrics[0].observation.value=130;
 const r=await executeUpdate({...m.args,input:{baselineRunId:m.run.id,current},mode:'upload',idempotencyKey:'next-update'});
 const s=await savedUpdate(m.details.get(r.id)!,userId,m.args.getOwn);expect(s.output.changes.find(c=>c.absolute_delta===5)).toBeTruthy();
 const replay=await executeUpdate({...m.args,input:{baselineRunId:s.input.baselineRunId,current:s.input.current},mode:'upload',original:m.details.get(r.id),idempotencyKey:'replay-key'});expect(replay.replayResult).toBe('identical');
});
it('idempotency conflicts and response-loss recovery include both demo steps',async()=>{
 const m=await setup();expect((await executeDemo(m.args)).id).toBe(m.run.id);expect(m.records).toHaveLength(2);
 const input={baselineRunId:m.saved.input.baselineRunId,current:structuredClone(m.saved.input.current)};input.current.metrics[0].observation.value=140;
 await expect(executeUpdate({...m.args,input,mode:'upload'})).rejects.toThrow('Idempotency conflict');
 const record=m.store.record;m.store.record=async r=>{await record(r);throw Error('response lost');};const recovered=await executeDemo({...m.args,idempotencyKey:'lost-demo'});expect(m.details.has(recovered.id)).toBe(true);
});
it('demo failure never writes an unlinked update and retry recovers retained baseline',async()=>{
 const m=memoryStore(),record=m.store.record,getOwn=async(u:string,id:string)=>m.details.get(id)??null;
 const args={userId,store:m.store,getOwn,idempotencyKey:'failure-key'};
 m.store.record=async r=>{if(r.modelId==='finance-company-update')throw Error('save failure');return record(r);};
 await expect(executeDemo(args)).rejects.toThrow('save failed');expect(m.records).toHaveLength(1);
 m.store.record=record;await executeDemo(args);expect(m.records).toHaveLength(2);
});
it.each(['owner','missing','failed','skill','model','hash','artifact','summary','snapshot','input','version','trial','source','config','mode'] as const)('rejects %s tampering',async field=>{
 const m=await setup();const r=m.detail;
 if(field==='owner'){await expect(savedUpdate(r,'22222222-2222-4222-8222-222222222222',m.args.getOwn)).rejects.toThrow();return;}
 if(field==='missing'){m.details.delete(m.saved.input.baselineRunId);}
 if(field==='failed')m.details.get(m.saved.input.baselineRunId)!.status='failed';
 if(field==='skill')r.skillId='research.company-onepager';
 if(field==='model')r.modelId='finance-company-onepager';
 if(field==='hash')r.hashes.output='sha256:'+'0'.repeat(64);
 if(field==='artifact')r.engineArtifactDigest='bad';
 if(field==='summary')r.resultDisplaySummary={added:100};
 if(field==='snapshot'){const p=JSON.parse(String(r.effectiveInput.payload));p.baseline.snapshot.metrics[0].observation.value=999;r.effectiveInput.payload=JSON.stringify(p);}
 if(field==='input')r.submittedInput.payload='{}';
 if(field==='version')r.modelVersion='2.0.0';
 if(field==='trial')(r.runtimeManifest.financeTrial as {adapter:{version:string}}).adapter.version='2.0.0';
 if(field==='source')r.sourceReferences=[];
 if(field==='config')r.hashes.config='bad';
 if(field==='mode')(r.runtimeManifest.financeTrial as {mode:string}).mode='live';
 await expect(savedUpdate(r,userId,m.args.getOwn)).rejects.toThrow();
});
it('client cannot replace baseline, and cycles are bounded before recursive lookup',async()=>{
 const m=await setup();await expect(executeUpdate({...m.args,input:m.saved.input,mode:'upload'})).rejects.toThrow();
 const get=vi.fn(m.args.getOwn);await expect(resolveBaseline(m.run.id,userId,get,new Set([m.run.id]))).rejects.toThrow('cycle');expect(get).not.toHaveBeenCalled();
 const p=JSON.parse(String(m.detail.effectiveInput.payload));p.baselineRunId=m.detail.id;m.detail.effectiveInput.payload=JSON.stringify(p);m.detail.submittedInput.payload=JSON.stringify(p);await expect(savedUpdate(m.detail,userId,get)).rejects.toThrow('cycle');
});
it('rejects wrong/failed/tampered onepager baseline and missing references',async()=>{
 for(const kind of ['skill','model','summary','input','artifact','failed','reference'] as const){const m=await setup(),b=m.details.get(m.saved.input.baselineRunId)!;
 if(kind==='skill')b.skillId='finance.data-search';if(kind==='model')b.modelId='other';if(kind==='summary')b.resultDisplaySummary={metrics:99};if(kind==='input')b.submittedInput.payload='{}';if(kind==='artifact')b.engineArtifactDigest='bad';if(kind==='failed')b.status='failed';if(kind==='reference')b.hashes.output='sha256:'+'0'.repeat(64);
 await expect(resolveBaseline(b.id,userId,m.args.getOwn)).rejects.toThrow();}
});
it('cannot replay with altered current input or mode',async()=>{const m=await setup();const input={baselineRunId:m.saved.input.baselineRunId,current:structuredClone(m.saved.input.current)};input.current.metrics[0].observation.value=160;await expect(executeUpdate({...m.args,input,original:m.detail,mode:'sample',idempotencyKey:'changed-replay'})).rejects.toThrow('Replay');});
it('reserves lineage depth before saving so a limit failure never persists an unreadable run',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2027-01-01'));
 try{
  const m=await setup();let id=m.run.id;
  for(let n=2;n<=31;n++){
   const current=structuredClone(m.saved.input.current);current.version_id='depth-'+n;current.as_of=new Date(Date.parse('2026-09-01')+n*86400000).toISOString().slice(0,10);
   id=(await executeUpdate({...m.args,input:{baselineRunId:id,current},mode:'upload',idempotencyKey:'depth-key-'+n})).id;
  }
  await expect(savedUpdate(m.details.get(id)!,userId,m.args.getOwn)).resolves.toHaveProperty('runId',id);
  const count=m.records.length,current=structuredClone(m.saved.input.current);current.version_id='too-deep';current.as_of='2026-12-01';
  await expect(executeUpdate({...m.args,input:{baselineRunId:id,current},mode:'upload',idempotencyKey:'depth-overflow'})).rejects.toThrow('depth limit');expect(m.records).toHaveLength(count);
 }finally{vi.useRealTimers();}
});
