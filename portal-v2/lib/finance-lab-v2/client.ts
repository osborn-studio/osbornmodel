import { extendedSkill } from './catalog';
import { dcfInputSchema, sensitivityInputSchema, candlestickInputSchema, macroInputSchema, stockMonitoringInputSchema } from './calculations';
export type Value = string | number | boolean | null | Value[] | Data;
export interface Data { [key:string]: Value }
export type Mode = 'sample'|'sample_derived'|'user';
export interface SavedView {runId:string;input:Data;output:Data;meta:Data;raw:Data;replayResult:string}
export interface Job {id:string;status:'queued'|'running'|'done'|'failed'|'cancelled';stage?:string;error?:string}
export const data = (value:unknown):Data => value && typeof value==='object' && !Array.isArray(value) ? value as Data : {};
export const list = (value:unknown):Data[] => Array.isArray(value)?value.map(data):[];
export function at(value:Value|undefined,path:(string|number)[]):Value|undefined { return path.reduce<Value|undefined>((node,key)=>node!==null&&typeof node==='object'?(node as Data)[key]:undefined,value); }
export function setAt(input:Data,path:(string|number)[],value:Value):Data { const next=structuredClone(input);let target:Data|Value[]=next;for(const key of path.slice(0,-1))target=(target as Data)[key] as Data|Value[];(target as Data)[path.at(-1)!]=value;return next; }
export const numeric = (value:string):Value => value.trim()===''?null:Number.isFinite(Number(value))?Number(value):value;
export const endpoint = (skillId:string) => `/api/finance/lab/${extendedSkill(skillId)?.kind==='research'?'research':'calculations'}?skillId=${encodeURIComponent(skillId)}`;
export const modeLabel = (mode:Value|undefined) => mode==='sample'?'固定合成样例':mode==='sample_derived'?'样例改编 · 仍为合成数据':mode==='user'?'用户提供 · 来源真实性未核验':'未返回模式';
export async function request(skillId:string,body?:Data,query='',signal?:AbortSignal):Promise<Data> {
 const response=await fetch(endpoint(skillId)+query,{credentials:'same-origin',cache:'no-store',signal,...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
 const raw=data(await response.json());
 if(!response.ok){const message=typeof raw.error==='string'?raw.error:String(data(raw.error).message??'请求未完成');const details=list(data(raw.error).details??raw.issues).map(i=>`${String(i.path??'')}: ${String(i.message??'')}`).join('；');throw new Error(`${response.status} · ${message}${details?' · '+details:''}`);}
 return raw;
}
export function savedView(raw:Data,research:boolean):SavedView {
 if(typeof raw.runId!=='string')throw new Error('云端未返回保存编号；结果尚未保留。');
 const input=research?data(data(raw.input).packet):data(raw.input),output=research?data(raw.result):data(raw.output);
 if(!Object.keys(input).length||!Object.keys(output).length)throw new Error('保存输入或结果不完整；请重新读取。');
 const meta=research?{mode:raw.mode??null,version:raw.version??null,inputHash:raw.inputHash??null,outputHash:raw.outputHash??null,derivedFromSampleId:data(raw.input).derivedFromSampleId??null}:data(raw.meta);
 return {runId:raw.runId,input,output,meta,raw,replayResult:String(raw.replayResult??(research?'重新分析不保证一致':'未返回'))};
}
const schemas:Record<string,{safeParse:(v:unknown)=>{success:boolean;error?:{issues:{path:PropertyKey[];message:string}[]}}}>={
 'equity.dcf-workbook':dcfInputSchema,'finance.sensitivity-analysis':sensitivityInputSchema,'equity.candlestick-analysis':candlestickInputSchema,'finance.macro-tracker':macroInputSchema,'equity.stock-monitoring':stockMonitoringInputSchema,
};
export function inputErrors(skillId:string,input:Data|null):string[]{
 if(!input)return ['请先加载教学输入或准备自己的材料。'];
 const schema=schemas[skillId];if(schema){const result=schema.safeParse(input);return result.success?[]:(result.error?.issues??[]).slice(0,8).map(i=>`${i.path.join('.')}: ${i.message}`);}
 const errors:string[]=[];for(const key of ['entity','asOf','currency','question'])if(typeof input[key]!=='string'||!String(input[key]).trim())errors.push(`${key} 不能为空`);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(input.asOf)))errors.push('资料截止日须为 YYYY-MM-DD');
 if(!/^[A-Z]{3}$/.test(String(input.currency)))errors.push('币种须为三位大写代码，例如 CNY');
 const docs=list(input.documents);if(!docs.length||docs.length>16)errors.push('材料数量须为 1–16 份');
 docs.forEach((d,i)=>{for(const key of ['id','locator','date','text'])if(typeof d[key]!=='string'||!String(d[key]).trim())errors.push(`材料 ${i+1} 的 ${key} 不能为空`);if(String(d.text??'').length>60000)errors.push(`材料 ${i+1} 超过 60,000 字符`);});
 if(docs.reduce((s,d)=>s+String(d.text??'').length,0)>120000)errors.push('材料合计超过 120,000 字符');return errors.slice(0,8);
}
export function blankInput(template:Data):Data {
 const keep=new Set(['currency','monetaryUnit','shareUnit','convention','interval','timezone','adjustment','frequency','seasonalBasis','type']);
 const clear=(v:Value,key=''):Value=>Array.isArray(v)?v.slice(0,1).map(x=>clear(x,key)):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,k==='inputMode'?'user_provided':clear(x,k)])):keep.has(key)?v:typeof v==='number'?null:typeof v==='boolean'?false:'';
 return data(clear(template));
}
export function changes(before:Data,after:Data,path=''):string[]{
 const out:string[]=[];for(const key of new Set([...Object.keys(before),...Object.keys(after)])){const a=before[key],b=after[key],p=path?`${path}.${key}`:key;if(JSON.stringify(a)===JSON.stringify(b))continue;if(a&&b&&typeof a==='object'&&typeof b==='object')out.push(...changes(a as Data,b as Data,p));else out.push(`${p}: ${Array.isArray(a)?`${a.length} 行`:typeof a==='object'?'原对象':String(a??'未填').slice(0,90)} → ${Array.isArray(b)?`${b.length} 行`:typeof b==='object'?'新对象':String(b??'未填').slice(0,90)}`);}return out;
}
