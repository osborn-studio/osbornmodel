'use client';
import { useState } from 'react';
import { getAt, setAt, numericValue, sampleDraft, type Data, type Value } from '@/lib/finance-lab/model';
import { labelFor, ENUMS, WORDS, NUMERIC_KEYS, META_KEYS } from '@/lib/finance-lab/fields';
import type { LabSkill, Path } from '@/lib/finance-lab/catalog';
type Props = {value:Value;path:Path;onChange:(path:Path,value:Value)=>void;template?:Value};
function Field({value,path,onChange}:Props) {
 const key = String(path.at(-1)), label = labelFor(key), numeric = typeof value === 'number' || (value === null || value === '') && NUMERIC_KEYS.has(key);
 const id = path.join('.');
 if(['schema_version','coverage'].includes(key))return <div className="lab-field"><span>{label}</span><strong>{WORDS[String(value)]??String(value)}</strong><small className="lab-muted">提交时由运行合同记录</small></div>;
 if (typeof value === 'boolean') return <label className="lab-check"><input data-path={id} aria-label={label} type="checkbox" checked={value} onChange={e=>onChange(path,e.target.checked)}/>{label}</label>;
 const choices = ENUMS[key];
 return <label className="lab-field"><span>{label}{value === null ? ' · 可空' : ''}</span>{choices ? <select data-path={id} value={String(value ?? '')} onChange={e=>onChange(path,e.target.value)}><option value="">请选择</option>{[...new Set([...choices,String(value ?? '')])].filter(Boolean).map(v=><option key={v} value={v}>{WORDS[v] ?? v}</option>)}</select> : <input data-path={id} type={numeric ? 'number' : 'text'} step={numeric?'any':undefined} value={value === null ? '' : String(value)} placeholder={value === null ? '未提供' : undefined} onChange={e=>onChange(path,numeric?numericValue(e.target.value):e.target.value)}/>}{value !== null && <button type="button" className="lab-null" title="明确标记为未提供；服务器会校验此字段是否允许缺失" onClick={()=>onChange(path,null)}>标记缺失</button>}</label>;
}
function RowFields({value,path,onChange,template}:Props) {
 if (value === null || typeof value !== 'object') return <Field value={value} path={path} onChange={onChange}/>;
 if (Array.isArray(value)) return <Rows value={value} path={path} onChange={onChange} template={template}/>;
 const entries=Object.entries(value), metadata=entries.filter(([k])=>META_KEYS.has(k)), main=entries.filter(([k])=>!META_KEYS.has(k));
 return <div className="lab-object"><div className="lab-fields">{main.map(([k,v])=><div key={k} className={v && typeof v==='object'?'lab-wide':undefined}><Node value={v} path={[...path,k]} onChange={onChange} template={getAt(template,[k])}/></div>)}</div>{metadata.length>0&&<details className="lab-metadata"><summary>期间、币种与来源 · {metadata.length} 项</summary><div className="lab-fields">{metadata.map(([k,v])=><Node key={k} value={v} path={[...path,k]} onChange={onChange} template={getAt(template,[k])}/>)}</div></details>}</div>;
}
function blankRow(path:Path, template:Value):Value {
 if(template!==undefined) return structuredClone(template);
 const key=String(path.at(-1));
 if(['facts'].includes(key) && path[0]==='review') return {source_document_id:'synthetic',source_locator:'',as_of:'2026-09-01',period:'2026-09-01',basis:'reported',unit:'units',currency:'USD',coverage:'synthetic',text:''};
 if(['evidence','assumptions','thesis'].includes(key)) return {key:'',text:'',source_document_ids:[],locator:''};
 if(['management_claims','analyst_inferences'].includes(key)) return {text:'',source_document_ids:[],source_locator:''};
 return '';
}
function Rows({value,path,onChange,template}:Omit<Props,'value'> & {value:Value[]}) {
 const [page,setPage]=useState(0), size=6, last=Math.max(0,Math.ceil(value.length/size)-1), current=Math.min(page,last);
 const start=current*size;
 const rows=value.slice(start,start+size);
 const fields=value.find(v=>v && !Array.isArray(v) && typeof v==='object') as Data | undefined;
 const columns=fields?.observation ? [...(fields.key?['key']:[]),'label','observation.value','observation.unit','observation.period'] : fields?Object.keys(fields).filter(k=>!META_KEYS.has(k)&&(!fields[k]||typeof fields[k]!=='object')).slice(0,6):[];
 const changeRow=(index:number,v:Value)=>onChange(path,value.map((old,i)=>i===index?v:old));
 return <div className="lab-rows"><div className="lab-row-head"><strong>{labelFor(String(path.at(-1)))} <small>{value.length} 条</small></strong><button type="button" onClick={()=>{onChange(path,[...value,blankRow(path,(Array.isArray(template)?template[0]:undefined)??value[0])]);setPage(Math.floor(value.length/size));}}>添加行</button></div>{!value.length&&<p className="lab-muted">暂无记录，可添加一行。</p>}
 {columns.length ? <div className="lab-scroll"><table className="lab-input-table"><thead><tr><th>行</th>{columns.map(k=><th key={k}>{labelFor(k.split('.').at(-1)!)}</th>)}<th>操作</th></tr></thead><tbody>{rows.map((row,i)=>{const n=start+i,record=row as Data;return <Row key={n} number={n} record={record} columns={columns} path={path} onChange={onChange} remove={()=>onChange(path,value.filter((_,j)=>j!==n))} template={Array.isArray(template)?template[0]:undefined}/>;})}</tbody></table></div> : rows.map((row,i)=><div className="lab-record" key={start+i}><Node value={row} path={[...path,start+i]} onChange={(_,v)=>changeRow(start+i,v)} template={Array.isArray(template)?template[0]:undefined}/><button type="button" onClick={()=>onChange(path,value.filter((_,j)=>j!==start+i))}>删除第 {start+i+1} 行</button></div>)}
 {value.length>size&&<div className="lab-pagination"><button type="button" disabled={!current} onClick={()=>setPage(current-1)}>上一页</button><span>{current+1} / {last+1} 页</span><button type="button" disabled={current===last} onClick={()=>setPage(current+1)}>下一页</button></div>}</div>;
}
function Row({number,record,columns,path,onChange,remove,template}:{number:number;record:Data;columns:string[];path:Path;onChange:Props['onChange'];remove:()=>void;template?:Value}) {
 const rest=structuredClone(record);
 for(const column of columns){const parts=column.split('.');if(parts.length===1)delete rest[column];else delete (rest[parts[0]] as Data)[parts[1]];}
 return <><tr><th scope="row">{number+1}</th>{columns.map(k=><td key={k}><Field value={getAt(record,k.split('.'))} path={[...path,number,...k.split('.')]} onChange={onChange}/></td>)}<td><button type="button" onClick={remove} aria-label={`删除第 ${number+1} 行`}>删除</button></td></tr>{Object.keys(rest).length>0&&<tr><td colSpan={columns.length+2}><details><summary>第 {number+1} 行 · 完整业务字段、期间与来源</summary><RowFields value={rest} path={[...path,number]} onChange={onChange} template={template}/></details></td></tr>}</>;
}
function Node(props:Props) {
 if(props.value===null&&props.path.at(-1)==='fx') return <div className="lab-field"><span>汇率证据 · 未提供</span><button type="button" onClick={()=>props.onChange(props.path,{rate:1,from:'USD',to:'CNY',source_document_id:'',source_locator:'',as_of:''})}>添加汇率证据</button></div>;
 if(props.path.at(-1)==='filters'&&props.value&&typeof props.value==='object'&&!Array.isArray(props.value)) {
  const filters=props.value as Data;
  return <div className="lab-fields">{['entity','metric','role','currency','unit','period','basis','source_document_id','as_of'].map(k=><label className="lab-field" key={k}>{labelFor(k)}筛选<input value={String(filters[k]??'')} onChange={e=>{const next={...filters};if(e.target.value)next[k]=e.target.value;else delete next[k];props.onChange(props.path,next);}}/></label>)}</div>;
 }
 return <RowFields {...props}/>;
}
export default function BusinessEditor({skill,draft,onChange}:{skill:LabSkill;draft:Data;onChange:(draft:Data)=>void}) {
 const template=sampleDraft(skill.id)??draft;
 const change=(path:Path,value:Value)=>onChange(setAt(draft,path,value));
 const represented=new Set(skill.sections.map(s=>s.path.split('.')[0]));
 const context=Object.fromEntries(Object.entries(draft).filter(([k,v])=>!['sources','baselineRunId'].includes(k)&&!Array.isArray(v)&&(!v||typeof v!=='object'||k==='company'||k==='period_basis')));
 const other=Object.fromEntries(Object.entries(draft).filter(([k])=>!represented.has(k)&&!['sources','baselineRunId'].includes(k)&&!(represented.has('$context')&&Object.hasOwn(context,k))));
 return <>{skill.id==='research.company-update'&&<p className="lab-baseline">保留基线：{String(draft.baselineRunId)}（不会随当前数值编辑而更换）</p>}{skill.sections.map((section,i)=>{const path=section.path==='$context'?[]:section.path.split('.');const value=section.path==='$context'?context:getAt(draft,path);return <section className="lab-form-section" key={section.path}><h3><span>{String(i+1).padStart(2,'0')}</span>{section.title}</h3>{section.hint&&<p className="lab-muted">{section.hint}</p>}<Node value={value} path={path} onChange={change} template={getAt(template,path)}/></section>;})}
 {draft.sources&&<details className="lab-form-section"><summary>来源登记表 · 可编辑</summary><Node value={draft.sources} path={['sources']} onChange={change} template={template.sources}/></details>}
 {Object.keys(other).length>0&&<details className="lab-form-section"><summary>共享输入与补充业务字段</summary><Node value={other} path={[]} onChange={change} template={template}/></details>}</>;
}
