// Browser imports are pure fixture data only; execution stays behind the cloud API.
import trading from '@/lib/finance-kernels/trading-comps/fixture.json';
import onepager from '@/lib/finance-kernels/company-onepager/fixture.json';
import forecast from '@/lib/finance-kernels/three-statement/fixture.json';
import facts from '@/lib/finance-kernels/financial-facts/fixture.json';
import review from '@/lib/finance-kernels/portfolio-review/fixture.json';
import { skillById, type Path } from './catalog';
import { labelFor } from './fields';
export type Value = string | number | boolean | null | Value[] | Data;
export type Data = { [key: string]: Value };
export type SavedRun = { runId: string; input: Data; output: Data; trial: { mode: string; version?: { engineVersion?: string; releaseDigest?: string }; inputDigest?: string; data?: unknown }; replayResult?: string };
export function sampleDraft(id: string): Data | null {
 const family = skillById(id)?.family;
 let input: unknown = null;
 if (family === 'facts') input = facts;
 if (family === 'review') input = review;
 if (family === 'forecast') input = forecast;
 if (family === 'trading') input = {as_of:trading.as_of,currency:'USD',unit:'million',period_basis:trading.period_basis,decimals:4,peers:trading.peers.map(p=>({...p,currency:'USD',unit:'million'}))};
 if (family === 'onepager') input = {...onepager,currency:'CNY',sources:['company-profile','financial-fixture','dcf-fixture','event-fixture','risk-fixture'].map(id=>({id,title:'Synthetic '+id,locator:'Bundled company-onepager fixture: '+id}))};
 return input ? structuredClone(input) as Data : null;
}
export function getAt(value: unknown, path: Path): Value {
 return path.reduce<unknown>((v,k) => v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined, value) as Value;
}
export function setAt(input: Data, path: Path, value: Value): Data {
 const copy = structuredClone(input);
 if (!path.length) return value as Data;
 let parent: Data | Value[] = copy;
 for (const key of path.slice(0,-1)) {
  const record = parent as Data;
  if (!record[key]) record[key] = {};
  parent = record[key] as Data | Value[];
 }
 (parent as Data)[path.at(-1)!] = value;
 return copy;
}
export const numericValue = (raw: string): number | '' => raw.trim() === '' ? '' : Number(raw);
function userCoverage(value: Value): Value {
 if (Array.isArray(value)) return value.map(userCoverage);
 if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v]) => [k,k === 'coverage' ? 'user-provided' : userCoverage(v)]));
 return value;
}
export function draftFromSaved(id: string, saved: {input: unknown}): Data {
 const input = saved.input as Data;
 return structuredClone(id === 'research.company-update' ? {baselineRunId: input.baselineRunId,current:input.current} : input);
}
export function runBody(id: string, input: Data | null, action: 'run'): {action:'run';input:Data;mode?:'upload'};
export function runBody(id: string, input: Data | null, action: 'sample'): {action:'sample'};
export function runBody(id: string, input: Data | null, action: 'run' | 'sample'): {action:'sample'} | {action:'run';input:Data;mode?:'upload'} {
 if (action === 'sample') return {action};
 if (!input) throw Error('请先准备输入；公司更新需先运行固定样例建立基线。');
 if (id === 'research.company-update') return {action,input:{baselineRunId:input.baselineRunId,current:input.current}};
 return {action,mode:'upload',input:skillById(id)?.family === 'review' ? userCoverage(input) as Data : structuredClone(input)};
}
export const endpointFor = (id: string) => '/api/finance/' + (id === 'finance.three-statement-forecast' ? 'three-statement' : id.split('.')[1]);
export function feedbackRequest(id: string, runId: string, rating: string, comment: string) {
 return id === 'equity.trading-comps' ? {url:`/api/runs/${encodeURIComponent(runId)}/events`,body:{kind:'feedback',rating,...(comment.trim()?{comment}:{})}} : {url:endpointFor(id),body:{action:'feedback',runId,rating,...(comment.trim()?{comment}:{})}};
}
export function validateDraft(id: string, input: Data | null): string[] {
 if (!input) return ['请先运行固定样例，建立可编辑的当前快照。'];
 const issues: string[] = [];
 const family=skillById(id)?.family;
 const ratios=new Set(['gross_margin','opex_percent_revenue','tax_rate','capex_percent_revenue','depreciation_percent_opening_ppe','dividend_payout']);
 if (new TextEncoder().encode(JSON.stringify(input)).length > (['forecast','onepager'].includes(skillById(id)?.family ?? '') ? 32768 : id === 'equity.trading-comps' ? 131072 : 65536)) issues.push('输入超过接口大小限制，请减少记录。');
 const visit = (v: Value, path: Path) => {
  const key=String(path.at(-1)), location=path.map(k=>/^\d+$/.test(String(k))?`第 ${Number(k)+1} 行`:labelFor(String(k))).join(' / ');
  if (typeof v === 'number' && !Number.isFinite(v)) issues.push(`${location}：请输入有限数字。`);
  if (typeof v === 'string' && v.trim() === '' && path.join('.')!=='query.text' && !path.includes('filters')) issues.push(`${location}：必填内容为空。`);
  if (v===null&&(['forecast','onepager','update'].includes(family??'') || family==='facts'&&key==='value' || family==='review'&&['shares','avg_cost','realized_pnl'].includes(key))) issues.push(`${location}：必填内容不能缺失。`);
  if(typeof v==='number'&&ratios.has(key)&&(v<0||v>1))issues.push(`${location}：请输入 0–1 的小数比率，例如 0.20 = 20%。`);
  if(typeof v==='number'&&['confidence','control_percent'].includes(key)&&(v<0||v>100))issues.push(`${location}：请输入 0–100 的百分数。`);
  if(Array.isArray(v)) {
   const identifiers=v.filter(row=>row&&typeof row==='object'&&!Array.isArray(row)).map(row=>{const d=row as Data;return d.id??d.ticker??d.key??d.label??(key==='bars'?d.time:undefined);}).filter(k=>k!==undefined);
   if(new Set(identifiers).size!==identifiers.length)issues.push(`${location}：编号、证券代码、指标名称或日期重复，请修改新增行。`);
   if(!v.length&&(['forecast','onepager','update'].includes(family??'')&&['forecasts','sources','source_document_ids','key_metrics','catalysts','risks','open_questions','data_gaps'].includes(key)))issues.push(`${location}：至少需要一条记录。`);
  }
  if (v && typeof v === 'object') Object.entries(v).forEach(([k,child])=>visit(child,[...path,k]));
 };
 visit(input,[]);
 return issues;
}
export function errorMessage(status: number, detail: string) {
 const messages: Record<number,string> = {401:'登录已失效，请重新登录。',403:'当前账号无此技能权限。',404:'运行或基线不存在，或不属于当前账号。',409:'保留记录或版本冲突，请刷新历史后重试。',413:'输入过大，请减少行数或文字。',422:'输入未通过校验，请检查必填项、日期、币种、单位和来源引用。',429:'请求过于频繁，请稍后重试。',503:'服务暂不可用，请稍后重试；本次重试沿用原请求编号。'};
 return (messages[status] ?? '请求失败，请重试。') + (detail ? ` (${detail})` : '');
}
