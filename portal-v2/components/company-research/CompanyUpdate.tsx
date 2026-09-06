'use client';
import {useEffect,useRef,useState} from 'react';
import {calculate,SnapshotSchema,MAX_BYTES,type Snapshot} from '@/lib/finance-kernels/company-update';
import type {savedUpdate,resolveBaseline} from '@/lib/finance-kernels/company-update/runtime';
type Saved=Awaited<ReturnType<typeof savedUpdate>>;
type Baseline=Awaited<ReturnType<typeof resolveBaseline>>;
type Item={id:string;modelId:string;createdAt:string};
const endpoint='/api/finance/company-update';
const control='rounded border border-[var(--border)] p-2 text-sm';
async function api(body?:object,query=''){
 const r=await fetch(endpoint+query,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
 if(!r.ok)throw Error((await r.json()).error??'请求失败');return r;
}
export default function CompanyUpdate(){
 const [baseline,setBaseline]=useState<Baseline|null>(null),[editor,setEditor]=useState(''),[saved,setSaved]=useState<Saved|null>(null),[history,setHistory]=useState<Item[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[evidence,setEvidence]=useState(''),[feedbackId,setFeedbackId]=useState('');
 const pending=useRef<{fingerprint:string;key:string}|null>(null);
 let current:Snapshot|null=null,preview:ReturnType<typeof calculate>|null=null,invalid='';
 try{if(editor){if(new TextEncoder().encode(editor).length>MAX_BYTES)throw Error('JSON 超过 64 KiB');current=SnapshotSchema.parse(JSON.parse(editor));if(baseline)preview=calculate(baseline.snapshot,current,{baselineRunId:baseline.runId,baselineOutputHash:baseline.outputHash,baselineSnapshotDigest:baseline.snapshotDigest});}}catch(e){invalid=e instanceof Error?e.message:'无效快照';}
 const dirty=!saved||editor!==JSON.stringify(saved.input.current,null,2)||baseline?.runId!==saved.input.baselineRunId;
 async function refresh(){setHistory((await (await api()).json()).runs);}
 useEffect(()=>{let active=true;api().then(r=>r.json()).then(d=>{if(active)setHistory(d.runs);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
 async function act(work:()=>Promise<void>){setBusy(true);setError('');try{await work();}catch(e){setError(e instanceof Error?e.message:'请求失败');}finally{setBusy(false);}}
 function open(data:Saved){setSaved(data);setBaseline(data.input.baseline);setEditor(JSON.stringify(data.input.current,null,2));}
 async function run(action:'sample'|'run'|'replay'){
  await act(async()=>{
   const body=action==='sample'?{action}:action==='replay'?{action,runId:saved!.runId}:{action,input:{baselineRunId:baseline!.runId,current:SnapshotSchema.parse(JSON.parse(editor))}};
   const fingerprint=JSON.stringify(body);if(pending.current?.fingerprint!==fingerprint)pending.current={fingerprint,key:crypto.randomUUID()};
   open(await (await api({...body,idempotencyKey:pending.current!.key})).json());pending.current=null;await refresh();
  });
 }
 async function select(id:string){await act(async()=>{
  const b:Baseline=await (await api(undefined,'?baselineRunId='+encodeURIComponent(id))).json();setBaseline(b);setSaved(null);
  // Carry facts unchanged into a dated draft; future dates remain blocked.
  const nextDay=new Date(Date.parse(b.snapshot.as_of)+86400000).toISOString().slice(0,10);
  setEditor(JSON.stringify({...b.snapshot,version_id:b.snapshot.version_id.slice(0,150)+':next',as_of:nextDay<=new Date().toISOString().slice(0,10)?nextDay:b.snapshot.as_of},null,2));
 });}
 async function exportRun(format:'json'|'html'){await act(async()=>{const r=await api({action:'export',runId:saved!.runId,format}),url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download=`company-update-${saved!.runId}.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});}
 return <section id="company-update" aria-label="公司跟踪更新" className="my-6 rounded-xl border border-[var(--border)] bg-white p-5" aria-busy={busy}>
  <h2 className="text-xl font-semibold">公司跟踪更新 · research.company-update</h2>
  <p className="my-3 text-sm">合成样例 / 用户 JSON · 确定性研究草稿。服务器核验本人不可变成功基线；无联网数据。论点变更仅为 draft-only · human-review-required；监控仅为 human-confirmation-required；交易操作：无。</p>
  <div className="flex flex-wrap gap-2"><button className={control} disabled={busy} onClick={()=>run('sample')}>一键合成更新样例</button><button className={control} disabled={busy||!preview} onClick={()=>run('run')}>保存新更新</button><button className={control} disabled={busy} onClick={()=>act(refresh)}>刷新更新历史</button></div>
  <p className="my-2 text-xs">样例分两步保留：合成一页纸基线 → 关联更新。失败后重试会恢复同一次保存。</p>
  <label className="block my-3">本人成功基线<select aria-label="选择更新基线" className={control+' block w-full'} disabled={busy} value={baseline?.runId??''} onChange={e=>{if(e.target.value)void select(e.target.value);}}><option value="">选择一页纸或先前更新</option>{history.map(r=><option key={r.id} value={r.id}>{r.modelId} · {r.createdAt} · {r.id}</option>)}</select></label>
  {baseline&&<p className="break-all text-xs">旧基线 {baseline.runId} · output {baseline.outputHash} · snapshot {baseline.snapshotDigest} · {baseline.snapshot.version_id} · as-of {baseline.snapshot.as_of}</p>}
  <label className="block my-3">上传新快照 JSON（64 KiB）<input type="file" accept=".json,application/json" disabled={busy||!baseline} onChange={e=>{const f=e.target.files?.[0];if(f)void act(async()=>{if(f.size>MAX_BYTES)throw Error('文件超过 64 KiB');const raw=await f.text();SnapshotSchema.parse(JSON.parse(raw));setEditor(raw);});}}/></label>
  <label htmlFor="company-update-json">新快照、来源注册、证据、假设、论点 JSON</label>
  <textarea id="company-update-json" className={control+' block w-full font-mono'} rows={16} maxLength={MAX_BYTES} value={editor} disabled={busy||!baseline} onChange={e=>setEditor(e.target.value)}/>
  <p className="my-2 text-xs">保留稳定 key；同名标签碰撞会被拒绝。必须提交更晚的 as-of 与不同 version_id。每项需要 source_document_ids 和 locator。</p>
  {(error||invalid)&&<p role="alert" className="my-2 text-red-700">未完成：{error||invalid}</p>}
  <p role="status">{dirty?'即时预览 · 未保存':`已保存 ${saved?.runId} · ${saved?.trial.mode} · ${saved?.replayResult}`}</p>
  {preview&&<><p className="my-3 font-semibold">{preview.status==='no-change'?'无变化 · No material changes':'差异草稿'} · 新增 {preview.summary.added} / 移除 {preview.summary.removed} / 变化 {preview.summary.changed} / 不可比 {preview.summary.incomparable} / 未变 {preview.summary.unchanged}</p>{!preview.newEvidence&&<p>无新证据笔记 · No new evidence</p>}<iframe title="公司更新即时预览" sandbox="" srcDoc={preview.html} className="my-3 h-[640px] w-full border"/></>}
  <div className="flex flex-wrap gap-2"><button className={control} disabled={busy||dirty} onClick={()=>exportRun('json')}>导出更新 JSON</button><button className={control} disabled={busy||dirty} onClick={()=>exportRun('html')}>导出更新 HTML</button><button className={control} disabled={busy||dirty} onClick={()=>run('replay')}>重放已保存更新</button></div>
  <label className="block my-3">反馈证据<input className={control+' block w-full'} value={evidence} maxLength={2000} onChange={e=>setEvidence(e.target.value)}/></label>
  <div className="flex gap-2">{(['helpful','not-helpful'] as const).map(rating=><button key={rating} className={control} disabled={busy||dirty} onClick={()=>act(async()=>{const d=await (await api({action:'feedback',runId:saved!.runId,rating,...(evidence?{comment:evidence}:{})})).json();setEvidence('');setError('');setFeedbackId(d.eventId);})}>反馈：{rating==='helpful'?'有帮助':'需改进'}</button>)}</div>
  {feedbackId&&<p role="status" className="my-2 break-all text-sm">反馈证据已保存 · {feedbackId}</p>}
  <h3 className="mt-5 font-semibold">本人更新历史</h3><ul>{history.filter(r=>r.modelId==='finance-company-update').map(r=><li key={r.id}><button className="py-2 text-sm underline" disabled={busy} onClick={()=>act(async()=>open(await (await api(undefined,'?runId='+r.id)).json()))}>{r.createdAt} · {r.id}</button></li>)}</ul>
 </section>;
}
