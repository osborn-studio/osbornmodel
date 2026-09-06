import {z} from 'zod';
import {assertEntitled,accessErrorResponse} from '@/lib/auth-server';
import {consumeRunRateLimit,serverRunStore,serverOwnerRunHistory,serverTrialEventStore} from '@/lib/runs/server';
import {OnePagerError} from '@/lib/finance-kernels/company-onepager/runtime';
import {recordTrialEvent} from '@/lib/runs/trial-events';
import {companyUpdateEnabled,companyOnepagerEnabled} from '@/lib/playground/finance-flags';
import {MAX_BYTES,MODEL_ID,SKILL_ID,calculate,UpdateValidationError} from '@/lib/finance-kernels/company-update';
import {UpdateError,RequestSchema,savedUpdate,executeUpdate,executeDemo,resolveBaseline,type GetOwn} from '@/lib/finance-kernels/company-update/runtime';
const headers={'cache-control':'private, no-store'};
async function authorize(){const user=await assertEntitled('skill',SKILL_ID);if(!companyUpdateEnabled())throw new UpdateError(503,'Company update disabled');return user;}
async function limit(user:string,action:'submit'|'detail'|'list'|'replay'){if(!await consumeRunRateLimit(user,action))throw new UpdateError(429,'Too many requests');}
async function reader(){
 const history=await serverOwnerRunHistory();
 const cache=new Map<string,ReturnType<GetOwn>>();
 const getOwn:GetOwn=(user,id)=>{const key=user+':'+id;if(!cache.has(key))cache.set(key,history.getOwn(user,id));return cache.get(key)!;};
 return {history,getOwn};
}
async function own(user:string,id:string,getOwn:GetOwn){if(!z.string().uuid().safeParse(id).success)throw new UpdateError(404,'Run not found');const run=await getOwn(user,id);if(!run)throw new UpdateError(404,'Run not found');await savedUpdate(run,user,getOwn);return run;}
function failure(error:unknown){return accessErrorResponse(error)??Response.json({error:error instanceof UpdateError || error instanceof UpdateValidationError?error.message:error instanceof z.ZodError?'Invalid request schema':'Update unavailable'}, {status:error instanceof UpdateError?error.status:error instanceof z.ZodError || error instanceof UpdateValidationError?422:503,headers});}
/** Stream bound also protects requests with no Content-Length. */
async function boundedJSON(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw new UpdateError(413, "Request exceeds 64 KiB");
  const reader = request.body?.getReader(); if (!reader) throw new UpdateError(400, "Missing body");
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BYTES) { await reader.cancel(); throw new UpdateError(413, "Request exceeds 64 KiB"); } chunks.push(value); }
  const all = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(all)); } catch { throw new UpdateError(400, "Invalid JSON"); }
}

export async function GET(request:Request){try{
 const user=await authorize(),p=new URL(request.url).searchParams;await limit(user.id,p.has('runId')||p.has('baselineRunId')?'detail':'list');
 const {history,getOwn}=await reader();
 if(p.has('baselineRunId')){const id=z.string().uuid().parse(p.get('baselineRunId'));return Response.json(await resolveBaseline(id,user.id,getOwn),{headers});}
 if(p.has('runId'))return Response.json(await savedUpdate(await own(user.id,p.get('runId')!,getOwn),user.id,getOwn),{headers});
 const runs=[];
 for(const modelId of [MODEL_ID,'finance-company-onepager']){
  const items=await history.listOwn({modelId,from:null,to:null,cursor:null,limit:25});
  for(const item of items.slice(0,25)){if(item.userId!==user.id||item.modelId!==modelId)continue;try{await resolveBaseline(item.id,user.id,getOwn);runs.push({id:item.id,modelId,createdAt:item.createdAt});}catch(error){
   // Invalid retained rows are hidden; storage failures remain visible and fail closed.
   if(error instanceof z.ZodError || ((error instanceof UpdateError || error instanceof OnePagerError) && [404,409].includes(error.status)))continue;
   throw error;
  }}
 }
 return Response.json({runs},{headers});
 }catch(e){return failure(e);}}
export async function POST(request:Request){try{
 const user=await authorize();await limit(user.id,'submit');const body=RequestSchema.parse(await boundedJSON(request));
 const {getOwn}=await reader();
 if(body.action==='preview'){const baseline=await resolveBaseline(body.input.baselineRunId,user.id,getOwn);return Response.json({baseline,output:calculate(baseline.snapshot,body.input.current,{baselineRunId:baseline.runId,baselineOutputHash:baseline.outputHash,baselineSnapshotDigest:baseline.snapshotDigest}),saved:false},{headers});}
 if(body.action==='export'||body.action==='feedback'){
  const run=await own(user.id,body.runId,getOwn);
  const {event,artifact}=await recordTrialEvent(await serverTrialEventStore(),user.id,run.id,body.action==='export'?{kind:'export',format:body.format}:{kind:'feedback',rating:body.rating,comment:body.comment??''});
  if(body.action==='feedback')return Response.json({eventId:event.eventId,runId:run.id},{headers});
  return new Response(artifact,{headers:{...headers,'x-content-type-options':'nosniff','content-security-policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'",'content-type':body.format==='html'?'text/html; charset=utf-8':'application/json','content-disposition':`attachment; filename="company-update-${run.id}.${body.format}"`}});
 }
 let run;
 if(body.action==='sample'){
  await assertEntitled('skill','research.company-onepager');if(!companyOnepagerEnabled())throw new UpdateError(503,'Synthetic baseline helper disabled');
  run=await executeDemo({userId:user.id,idempotencyKey:body.idempotencyKey,store:serverRunStore(),getOwn});
 }else if(body.action==='replay'){
  await limit(user.id,'replay');const original=await own(user.id,body.runId,getOwn),saved=await savedUpdate(original,user.id,getOwn);
  run=await executeUpdate({userId:user.id,input:{baselineRunId:saved.input.baselineRunId,current:saved.input.current},mode:saved.trial.mode as 'sample'|'upload',idempotencyKey:body.idempotencyKey,store:serverRunStore(),getOwn,original});
 }else run=await executeUpdate({userId:user.id,input:body.input,mode:'upload',idempotencyKey:body.idempotencyKey,store:serverRunStore(),getOwn});
 return Response.json(await savedUpdate(await own(user.id,run.id,getOwn),user.id,getOwn),{status:201,headers});
 }catch(e){return failure(e);}}
