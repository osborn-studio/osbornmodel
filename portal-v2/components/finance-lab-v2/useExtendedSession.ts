'use client';
import {useWorkspaceDrafts} from '@/components/experience/DraftMemory';
import { useCallback, useEffect, useRef, useState } from 'react';
import { blankInput, data, endpoint, list, request, savedView, type Data, type Job, type Mode, type SavedView } from '@/lib/finance-lab-v2/client';
interface Session {draft:Data|null;sample:Data|null;sampleId:string;mode:Mode;saved:SavedView|null;history:Data[];nextCursor:string|null;jobs:Job[];job:Job|null;busy:boolean;error:string;notice:string;feedback:string;tab:string;retry:Data|null;loadedInitialRunId:string|null;failedInitialRunId:string|null}
const empty:Session={draft:null,sample:null,sampleId:'',mode:'sample',saved:null,history:[],nextCursor:null,jobs:[],job:null,busy:false,error:'',notice:'',feedback:'',tab:'results',retry:null,loadedInitialRunId:null,failedInitialRunId:null};
function jobView(raw:Data):Job {const id=String(raw.jobId??raw.id??'');if(!id)throw new Error('云端未返回任务编号，请重试同一请求。');const status=String(raw.status??'queued');if(!['queued','running','done','failed','cancelled'].includes(status))throw new Error('未知的云端任务状态。');return {id,status:status as Job['status'],stage:typeof raw.stage==='string'?raw.stage:undefined,error:typeof raw.error==='string'?raw.error:undefined};}
export function useExtendedSession(skillId:string,allowed:boolean,research:boolean,initialRunId?:string){
 const cache=useWorkspaceDrafts();
 const [sessions,setSessions]=useState<Record<string,Session>>(()=>{const draft=!initialRunId&&cache?.get('extended:'+skillId) as Pick<Session,'draft'|'mode'|'sampleId'>|undefined;return draft?{[skillId]:{...empty,...draft}}:{};}),locks=useRef(new Set<string>()),alive=useRef(true);
 const s=sessions[skillId]??empty,jobId=s.job?.id,jobStatus=s.job?.status;
 const update=useCallback((patch:Partial<Session>|((value:Session)=>Partial<Session>))=>{if(alive.current)setSessions(all=>{const prior=all[skillId]??empty;return {...all,[skillId]:{...prior,...(typeof patch==='function'?patch(prior):patch)}};});},[skillId]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const initialLoading=!!(allowed&&initialRunId&&s.loadedInitialRunId!==initialRunId&&s.failedInitialRunId!==initialRunId);
 useEffect(()=>{if(allowed&&s.draft&&!initialLoading)cache?.set('extended:'+skillId,{draft:s.draft,mode:s.mode,sampleId:s.sampleId});},[cache,allowed,skillId,s.draft,s.mode,s.sampleId,initialLoading]);
 useEffect(()=>{
  if(!allowed||!initialRunId||s.loadedInitialRunId===initialRunId||s.failedInitialRunId===initialRunId)return;
  const controller=new AbortController();let active=true;
  request(skillId,undefined,`&runId=${encodeURIComponent(initialRunId)}`,controller.signal).then(raw=>{
   if(!active)return;const saved=savedView(raw,research);
   update({saved,draft:saved.input,mode:saved.meta.mode as Mode,loadedInitialRunId:initialRunId,failedInitialRunId:null,error:'',notice:'已读取本人保留输入及结果。'});
  }).catch(error=>{if(active)update({failedInitialRunId:initialRunId,error:error instanceof Error?error.message:'本人保留运行读取失败。'});});
  return()=>{active=false;controller.abort();};
 },[allowed,initialRunId,research,s.loadedInitialRunId,s.failedInitialRunId,skillId,update]);
 useEffect(()=>{
  if(!allowed)return;let active=true;
  request(skillId,undefined,'&sample=true').then(raw=>{if(!active)return;const sample=data(research?raw.packet:raw.input);if(!Object.keys(sample).length||typeof raw.sampleId!=='string')throw new Error('样例输入暂不可用。');update(prior=>({sample,sampleId:String(raw.sampleId),...(prior.draft?{}:{draft:sample,mode:'sample' as const})}));}).catch(error=>{if(active)update({error:error instanceof Error?error.message:'样例读取失败'});});
  request(skillId).then(raw=>{if(active)update({history:list(raw.runs),nextCursor:typeof raw.nextCursor==='string'?raw.nextCursor:null});}).catch(error=>{if(active)update({error:error instanceof Error?error.message:'历史读取失败'});});
  if(research)request(skillId,undefined,'&jobs=true').then(raw=>{if(active)update({jobs:list(raw.jobs).map(jobView)});}).catch(error=>{if(active)update({error:error instanceof Error?error.message:'任务读取失败'});});
  return()=>{active=false;};
 },[allowed,research,skillId,update]);
 useEffect(()=>{
  if(!allowed||!research||!jobId||!jobStatus||!['queued','running'].includes(jobStatus))return;let active=true;let timer:ReturnType<typeof setTimeout>;
  const poll=async()=>{try{const raw=await request(skillId,undefined,`&jobId=${encodeURIComponent(jobId)}`);if(!active)return;const job=jobView(raw);update({job});if(['queued','running'].includes(job.status))timer=setTimeout(poll,2500);else update({notice:job.status==='done'?'云端生成完成，请保留报告后核对结果。':job.status==='cancelled'?'任务已取消。':'生成失败，未保存为成功报告。'});}catch(error){if(active)update({error:error instanceof Error?error.message:'任务状态读取失败；可手动刷新。'});}};
  timer=setTimeout(poll,1500);return()=>{active=false;clearTimeout(timer);};
 },[allowed,research,jobId,jobStatus,skillId,update]);
 const busyStart=()=>{if(!allowed||initialLoading||locks.current.has(skillId))return false;locks.current.add(skillId);update({busy:true,error:'',notice:''});return true;};
 const finish=()=>{locks.current.delete(skillId);update({busy:false});};
 async function perform(body:Data){if(!busyStart())return;update({retry:body});try{const raw=await request(skillId,body);if(research){update({job:jobView(raw),notice:'任务已提交到云端；尚未产生保留报告。',retry:null});}else update({saved:savedView(raw,false),feedback:'',notice:'云端已保留本次计算。',retry:null});}catch(error){update({error:error instanceof Error?error.message:'请求未完成。'});}finally{finish();}}
 const run=(action:'sample'|'run'|'replay')=>{
  const idempotencyKey=crypto.randomUUID();let body:Data;
  if(action==='replay'){if(!s.saved)return;body={action:research?'reanalyze':'replay',runId:s.saved.runId,idempotencyKey};}
  else if(action==='sample')body={action:'sample',idempotencyKey};
  else {if(!s.draft)return;body={action:'run',[research?'packet':'input']:s.draft,mode:s.mode,idempotencyKey,...(s.mode==='sample_derived'||research&&s.mode==='sample'?{derivedFromSampleId:s.sampleId}:{})};}
  void perform(body);
 };
 async function jobAction(action:'cancel'|'retain'|'refresh',jobId=s.job?.id){if(!jobId||!busyStart())return;try{const raw=action==='refresh'?await request(skillId,undefined,`&jobId=${encodeURIComponent(jobId)}`):await request(skillId,{action,jobId});if(action==='retain')update({saved:savedView(raw,true),notice:'报告已保留，仍需人工核验。',retry:null});else if(action==='cancel')update({job:{id:jobId,status:'cancelled'},notice:'任务已取消，未标记为成功报告。'});else update({job:jobView(raw)});}catch(error){update({error:error instanceof Error?error.message:'任务操作未完成。'});}finally{finish();}}
 async function load(runId:string){if(!busyStart())return;try{const saved=savedView(await request(skillId,undefined,`&runId=${encodeURIComponent(runId)}`),research);update({saved,draft:saved.input,mode:saved.meta.mode as Mode,...(runId===initialRunId?{loadedInitialRunId:runId,failedInitialRunId:null}:{}),notice:'已读取本人保留输入及结果。'});}catch(error){update({error:error instanceof Error?error.message:'读取失败。'});}finally{finish();}}
 async function refresh(more=false){if(!busyStart())return;try{const raw=await request(skillId,undefined,more&&s.nextCursor?`&cursor=${encodeURIComponent(s.nextCursor)}`:'');update(prior=>({history:more?[...prior.history,...list(raw.runs)]:list(raw.runs),nextCursor:typeof raw.nextCursor==='string'?raw.nextCursor:null}));if(research){const rawJobs=await request(skillId,undefined,'&jobs=true');update({jobs:list(rawJobs.jobs).map(jobView)});}}catch(error){update({error:error instanceof Error?error.message:'历史刷新失败。'});}finally{finish();}}
 async function reloadSample(){if(!busyStart())return;try{const raw=await request(skillId,undefined,'&sample=true'),sample=data(research?raw.packet:raw.input);if(!Object.keys(sample).length||typeof raw.sampleId!=='string')throw new Error('样例输入暂不可用。');update(prior=>({sample,sampleId:String(raw.sampleId),...(prior.draft?{}:{draft:sample,mode:'sample' as const})}));}catch(error){update({error:error instanceof Error?error.message:'样例读取失败。'});}finally{finish();}}
 async function feedback(rating:'helpful'|'not-helpful'){if(!s.saved||!busyStart())return;try{await request(skillId,{action:'feedback',runId:s.saved.runId,rating,comment:s.feedback});update({notice:'反馈已关联当前保留运行。'});}catch(error){update({error:error instanceof Error?error.message:'反馈未保存。'});}finally{finish();}}
 async function exportRun(format:'json'|'html'){if(!s.saved||!busyStart())return;try{const response=await fetch(endpoint(skillId),{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({action:'export',runId:s.saved.runId,format})});if(!response.ok)throw new Error(`${response.status} · 导出未完成，请重试。`);const url=URL.createObjectURL(await response.blob()),link=document.createElement('a');link.href=url;link.download=`finance-${s.saved.runId}.${format}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);update({notice:'已准备保留产物下载；浏览器下载结果请自行确认。'});}catch(error){update({error:error instanceof Error?error.message:'导出未完成。'});}finally{finish();}}
 return {s:{...s,busy:s.busy||initialLoading},update,run,perform,jobAction,load,refresh,reloadSample,feedback,exportRun,
  edit:(draft:Data)=>update({draft,mode:s.mode==='user'?'user':JSON.stringify(draft)===JSON.stringify(s.sample)?'sample':'sample_derived',retry:null}),
  reset:()=>{if(s.sample)update({draft:structuredClone(s.sample),mode:'sample',retry:null,notice:'已恢复合成教学输入；已有保留结果未被改写。'});},
  user:()=>{if(s.sample)update({draft:blankInput(s.sample),mode:'user',retry:null,notice:'已清空教学数值和原文。请填写自己的数据；来源真实性仍未核验。'});},
 };
}
