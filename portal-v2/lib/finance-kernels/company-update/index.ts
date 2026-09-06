import { z } from 'zod';
import fixture from './fixture.json';
import { buildCompanyUpdateDelta } from './upstream';
import { escapeHTML, type OnePagerInput } from '../company-onepager';
export class UpdateValidationError extends Error {}
export const SKILL_ID='research.company-update', MODEL_ID='finance-company-update', VERSION='1.0.0', MAX_BYTES=65536;
export const text=(max:number)=>z.string().min(1).max(max).refine(s=>s.trim()===s && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s),'Unsafe text');
const date=text(10).regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s && s<=new Date().toISOString().slice(0,10));
const ids=z.array(text(64)).min(1).max(8).refine(a=>new Set(a).size===a.length);
const note=z.object({key:text(160),text:text(500),source_document_ids:ids,locator:text(256)}).strict();
const observation=z.object({value:z.union([z.number().finite(),text(120)]),unit:text(40),basis:text(80),period:text(40),currency:z.string().regex(/^[A-Z]{3}$|^N\/A$/),as_of:date,source_document_ids:ids,locator:text(256)}).strict();
export const SnapshotSchema=z.object({version_id:text(160),as_of:date,metrics:z.array(z.object({key:text(160),label:text(80),observation}).strict()).max(64),sources:z.array(z.object({id:text(64),title:text(120),locator:text(256)}).strict()).min(1).max(32),evidence:z.array(note).max(32),assumptions:z.array(note).max(32),thesis:z.array(note).max(32)}).strict().superRefine((v,ctx)=>{
 const issue=(message:string)=>ctx.addIssue({code:'custom',message});
 for(const rows of [v.metrics,v.evidence,v.assumptions,v.thesis]) if(new Set(rows.map(r=>r.key)).size!==rows.length)issue('Duplicate key');
 const sources=new Set(v.sources.map(s=>s.id));if(sources.size!==v.sources.length)issue('Duplicate source');
 for(const item of [...v.metrics.map(m=>m.observation),...v.evidence,...v.assumptions,...v.thesis])if(item.source_document_ids.some(id=>!sources.has(id)))issue('Unknown source document');
 for(const m of v.metrics)if(m.observation.as_of>v.as_of)issue('Observation after snapshot as-of');
});
export type Snapshot=z.infer<typeof SnapshotSchema>;
export const InputSchema=z.object({baselineRunId:z.string().uuid(),current:SnapshotSchema}).strict();
export type UpdateInput=z.infer<typeof InputSchema>;
/** Stable injective mapping: namespace + exact NFC label encoded with encodeURIComponent; never array position. Collisions fail closed. */
export function adaptOnePager(input:OnePagerInput,runId:string):Snapshot {
 return SnapshotSchema.parse({version_id:'onepager:'+runId,as_of:input.as_of,sources:input.sources,evidence:[],assumptions:[],thesis:[],metrics: (['key_metrics','valuation'] as const).flatMap(group=>input[group].map((m,i)=>({key:`onepager:${group}:${encodeURIComponent(m.label.normalize('NFC'))}`,label:m.label,observation:{value:m.observation.value,unit:m.observation.unit,period:m.observation.period,basis:m.observation.basis,as_of:m.observation.as_of,source_document_ids:m.observation.source_document_ids,currency:input.currency,locator:`run ${runId} /${group}/${i}/observation`}})))});
}
/** Fixed synthetic revision; only usable with the fixed synthetic onepager. */
export function demoCurrent(previous:Snapshot):Snapshot {const c=structuredClone(previous);c.version_id=fixture.version_id;c.as_of=fixture.as_of;c.metrics[0].observation.value=fixture.revenue;c.metrics[0].observation.source_document_ids=[fixture.source.id];c.metrics[0].observation.locator=fixture.source.locator;c.sources.push(fixture.source);return SnapshotSchema.parse(c);}
export type BaselineBinding={baselineRunId:string;baselineOutputHash:string;baselineSnapshotDigest:string};
export function calculate(rawPrevious:Snapshot,rawCurrent:Snapshot,binding?:BaselineBinding) {
 const previous=SnapshotSchema.parse(rawPrevious),current=SnapshotSchema.parse(rawCurrent);
 if(previous.version_id===current.version_id || current.as_of<=previous.as_of)throw new UpdateValidationError('Version must differ and as-of must move forward');
 const base=buildCompanyUpdateDelta({previous,current});
 const before=new Map(previous.metrics.map(m=>[m.key,m]));
 const after=new Map(current.metrics.map(m=>[m.key,m]));
 const changes=[...new Set([...before.keys(),...after.keys()])].sort().map(key=>{
  const p=before.get(key)?.observation??null,c=after.get(key)?.observation??null;
  const mismatch=p&&c&&(['unit','basis','period','currency'] as const).filter(k=>p[k]!==c[k]);
  const delta=base.changes.find(d=>d.key===key);
  const status=!p?'added':!c?'removed':mismatch&&mismatch.length?'incomparable':delta?.status??'unchanged';
  const absolute_delta=status==='changed'?delta?.absolute_delta??null:null,pct_delta=status==='changed'?delta?.pct_delta??null:null;
  if((absolute_delta!==null&&!Number.isFinite(absolute_delta))||(pct_delta!==null&&!Number.isFinite(pct_delta)))throw new UpdateValidationError('Numeric delta overflow');
  return {key,label:after.get(key)?.label??before.get(key)!.label,status,previous:p,current:c,absolute_delta,pct_delta,reason:mismatch&&mismatch.length?mismatch.join('/')+' mismatch':null,previous_zero:p?.value===0};
 });
 const summary={added:0,removed:0,changed:0,incomparable:0,unchanged:0};for(const d of changes)summary[d.status as keyof typeof summary]++;
 const notes=(['evidence','assumptions','thesis'] as const).map(kind=>({kind,previous:previous[kind],current:current[kind],changed:JSON.stringify(previous[kind])!==JSON.stringify(current[kind]),action:kind==='thesis'?'draft-only · human-review-required':'source-backed input'}));
 const newEvidence=current.evidence.filter(n=>!previous.evidence.some(p=>JSON.stringify(p)===JSON.stringify(n))).length;
 const material=summary.added+summary.removed+summary.changed+summary.incomparable+notes.filter(n=>n.changed).length;
 const status=material===0?'no-change' as const:'changes' as const;
 const gaps=['User facts are not independently verified; external data was not fetched.'];
 if(!newEvidence)gaps.push('No new evidence notes supplied.');
 for(const [side,s] of [['previous',previous],['current',current]] as const)for(const m of s.metrics)if(m.observation.as_of<s.as_of)gaps.push(`${side} ${m.key}: source/as-of gap (${m.observation.as_of} < ${s.as_of})`);
 const e=escapeHTML;
 const content={status,summary,changes,notes,newEvidence,gaps,previous,current,...(binding?{baseline:binding}:{}),lineage:base.lineage,thesis_action:'draft-only · human-review-required',monitor_action:'draft-only · human-confirmation-required',trade_action:'none' as const};
 const obs=(o:typeof changes[number]['previous'])=>o?`<b>${e(o.value)} ${e(o.unit)}</b><br>${e(o.currency)} · ${e(o.basis)} · ${e(o.period)}<br>as-of ${e(o.as_of)}<br>${e(o.source_document_ids.join(', '))}<br>${e(o.locator)}`:'Unavailable';
 const noteRows=(rows:Snapshot['evidence'])=>rows.length?rows.map(n=>`<p><b>${e(n.key)}</b>: ${e(n.text)}<br>${e(n.source_document_ids.join(', '))} · ${e(n.locator)}</p>`).join(''):'No supplied statements';
 const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Company update draft</title><style>body{font:14px/1.5 system-ui;color:#18252b;margin:24px}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{border:1px solid #ccd6d8;padding:8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}p{overflow-wrap:anywhere}h1{font-size:24px}small{color:#52646d}@media(max-width:600px){body{margin:8px}td,th{padding:4px;font-size:11px}}</style></head><body><h1>${status==='no-change'?'无变化 · No material changes':'公司研究更新草稿'}</h1><p>draft-only · human-review-required · monitor: human-confirmation-required · trade action: none</p><p>旧 ${e(previous.version_id)} · ${e(previous.as_of)} → 新 ${e(current.version_id)} · ${e(current.as_of)}</p>${binding?`<p>Baseline run ${e(binding.baselineRunId)}<br>Output hash ${e(binding.baselineOutputHash)}<br>Snapshot digest ${e(binding.baselineSnapshotDigest)}</p>`:''}<p>${Object.entries(summary).map(([k,v])=>e(k)+': '+v).join(' · ')}</p><table><thead><tr><th>Metric / status</th><th>Previous</th><th>Current</th><th>Delta</th></tr></thead><tbody>${changes.map(d=>`<tr><td>${e(d.label)}<br>${e(d.key)}<br>${e(d.status)}</td><td>${obs(d.previous)}</td><td>${obs(d.current)}</td><td>${e(d.absolute_delta??'Unavailable')}<br>ratio ${e(d.pct_delta??(d.previous_zero?'Unavailable: previous zero':'Unavailable'))}<br>${e(d.reason??'')}</td></tr>`).join('')}</tbody></table>${notes.map(n=>`<h2>${e(n.kind)} · ${e(n.action)}</h2><table><tr><th>Previous</th><th>Current</th></tr><tr><td>${noteRows(n.previous)}</td><td>${noteRows(n.current)}</td></tr></table>`).join('')}<h2>Source registries</h2>${([['Previous',previous],['Current',current]] as const).map(([side,s])=>`<h3>${side}</h3>${s.sources.map(d=>`<p>${e(d.id)} · ${e(d.title)} · ${e(d.locator)}</p>`).join('')}`).join('')}<h2>Coverage gaps</h2>${gaps.map(g=>`<p>${e(g)}</p>`).join('')}</body></html>`;
 return {...content,html};
}
export type UpdateOutput=ReturnType<typeof calculate>;
