import fixture from './fixture.json';
import { buildEarningsInterpretation, buildOperatingDriverReconciliation } from './analysis-contract';
import type { SourcedObservation } from './update-contract';
import { InputSchema, type FactInput, type FinancialFact, type FactSkill } from './schema';
export * from './schema';
export const sampleInput: FactInput = InputSchema.parse(fixture);
export const escapeHTML = (v: unknown) => String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
export function factGaps(f: FinancialFact): string[] {
 return [...(['unit','period','basis','as_of','source_locator'] as const).filter(k=>!f[k]), ...(f.monetary&&!f.currency?['currency']:[]), ...(!f.source_document_ids.length?['source_document_ids']:[])];
}
function observation(f: FinancialFact): SourcedObservation {
 return {value:f.value,unit:JSON.stringify([f.monetary,f.currency,f.unit]),period:f.period!,basis:f.basis!,as_of:f.as_of!,source_document_ids:f.source_document_ids};
}
/** Prior comparisons are YoY only: same fiscal quarter (or full year), immediately preceding year. */
function priorPeriod(actual: string, prior: string) {
 if(actual.startsWith('FY'))return prior===`FY${Number(actual.slice(2))-1}`;
 return prior===`${Number(actual.slice(0,4))-1}${actual.slice(4)}`;
}
function mismatch(a:FinancialFact|undefined,b:FinancialFact|undefined,period:string,prior=false, cash=false):string|null {
 if(!a||!b)return 'missing-inputs';
 if(factGaps(a).length||factGaps(b).length)return 'metadata-gaps';
 if(a.entity!==b.entity || (!cash && a.metric!==b.metric))return 'entity-or-metric-mismatch';
 if(a.monetary!==b.monetary||a.currency!==b.currency)return 'currency-mismatch';
 if(a.unit!==b.unit)return 'unit-mismatch';
 if(a.basis!==b.basis)return 'basis-mismatch';
 if(a.period!==period || (prior?!priorPeriod(a.period!,b.period!):a.period!==b.period))return 'period-mismatch';
 return null;
}
function search(input:FactInput) {
 const terms=input.query.text.toLowerCase().split(/\s+/).filter(Boolean);
 return input.facts.filter(f=>terms.every(t=>[f.id,f.entity,f.metric,f.source_locator,...f.source_document_ids].join(' ').toLowerCase().includes(t)) && Object.entries(input.query.filters).every(([key,value])=>key==='source_document_id'?f.source_document_ids.includes(value!):f[key as keyof FinancialFact]===value)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).slice(0,input.query.limit);
}
function earnings(input:FactInput) {
 const get=(id:string|undefined)=>input.facts.find(f=>f.id===id), period=input.earnings.reporting_period;
 const metrics=input.earnings.metrics.map(m=>{
  const actual=get(m.actual),prior=get(m.prior),consensus=get(m.consensus);
  const er=mismatch(actual,consensus,period),pr=mismatch(actual,prior,period,true);
  const bridge=actual && !factGaps(actual).length && actual.period===period ? buildEarningsInterpretation({reporting_period:period,metrics:[{key:m.key,label:m.key,actual:observation(actual),...(er?{}:{estimate:observation(consensus!)}),...(pr?{}:{prior:observation(prior!)}),favorable_direction:m.favorable_direction}]}).metrics[0]:null;
  const unavailable=(reason:string|null)=>({status:reason==='missing-inputs'?'unavailable':'incomparable',absolute_delta:null,pct_delta:null,reason});
  return {key:m.key,actual:actual??null,prior:prior??null,consensus:consensus??null,actual_vs_estimate:er||!bridge?unavailable(er):{status:'compared',absolute_delta:bridge.actual_vs_estimate.absolute_delta,pct_delta:bridge.actual_vs_estimate.pct_delta,reason:consensus!.value===0?'zero-benchmark':null},actual_vs_prior:pr||!bridge?unavailable(pr):{status:'compared',absolute_delta:bridge.actual_vs_prior.absolute_delta,pct_delta:bridge.actual_vs_prior.pct_delta,reason:prior!.value===0?'zero-prior':null},surprise:bridge?.surprise??'unavailable'};
 });
 const cf=get(input.earnings.cash_conversion.operating_cash_flow),ni=get(input.earnings.cash_conversion.net_income);
 const reason=(cf && !cf.monetary) || (ni && !ni.monetary) ? "nonmonetary-cash-input" : mismatch(cf,ni,period,false,true);
 const cash_conversion=reason?{status:reason==='missing-inputs'?'unavailable':'incomparable',ratio:null,reason}:buildEarningsInterpretation({reporting_period:period,metrics:[],cash_conversion:{operating_cash_flow:observation(cf!),net_income:observation(ni!)}}).cash_conversion;
 return {reporting_period:period,prior_policy:'same-quarter-or-FY-previous-year',metrics,cash_conversion};
}
function operating(input:FactInput) {
 const o=input.operating,total=input.facts.find(f=>f.id===o.reported_total);
 const drivers=o.drivers.map(d=>({...d,fact:input.facts.find(f=>f.id===d.fact_id)!}));
 const missing=o.expected_driver_keys.filter(k=>!o.drivers.some(d=>d.key===k)).sort();
 const notes={management_claims:o.management_claims.map(n=>({...n,classification:'management-claim' as const})),analyst_inferences:o.analyst_inferences.map(n=>({...n,classification:'analyst-inference' as const}))};
 const reason=!total?'missing-reported-total':factGaps(total).length?'metadata-gaps':total.period!==o.reporting_period?'period-mismatch':drivers.map(d=>mismatch(total,d.fact,o.reporting_period,false,true)).find(Boolean)??null;
 if(reason)return {reporting_period:o.reporting_period,reported_total:total??null,drivers,reconciliation_status:'unavailable',derived_total:null,absolute_gap:null,missing_driver_keys:missing,tolerance_ratio:o.tolerance_ratio,reason,...notes};
 const result=buildOperatingDriverReconciliation({reporting_period:o.reporting_period,reported_total:observation(total!),expected_driver_keys:o.expected_driver_keys,drivers:drivers.map(d=>({key:d.key,label:d.label,kind:d.kind,contribution:observation(d.fact)})),tolerance_ratio:o.tolerance_ratio});
 return {...result,reported_total:total!,drivers,tolerance_ratio:o.tolerance_ratio,reason:missing.length?'missing-drivers':null,...notes};
}
export function sourceReferences(input:FactInput) {
 return input.sources.map(s=>({id:s.id,title:s.title,...(s.locator?{locator:s.locator}:{})}));
}
/** F0 has one summary currency/unit/as-of. Scope it to the first complete monetary fact; individual facts retain all dimensions. */
export function dataContext(input:FactInput) {
 const anchor=input.facts.find(f=>f.monetary&&!factGaps(f).length);
 return {asOf:anchor?.as_of??null,currency:anchor?.currency??null,unit:anchor?.unit??null,periods:[...new Set(input.facts.flatMap(f=>f.period?[f.period]:[]))],sources:sourceReferences(input)};
}
export function calculate(raw:FactInput,skill:FactSkill) {
 const input=InputSchema.parse(raw);
 const gaps=input.facts.flatMap(f=>factGaps(f).map(g=>`${f.id}: missing ${g}`));
 for(const s of input.sources)for(const field of ['locator','as_of'] as const)if(!s[field])gaps.push(`${s.id}: missing source ${field}`);
 const currencies=[...new Set(input.facts.filter(f=>f.monetary).map(f=>f.currency))];
 if(currencies.length>1)gaps.push('Multiple currencies: no FX conversion or aggregation; metadata summary scopes to contextFactId');
 const data=dataContext(input);
 const result={coverage:'supplied-facts-only' as const,contextFactId:input.facts.find(f=>f.monetary&&!factGaps(f).length)?.id??null,search:skill==='finance.data-search'?search(input):null,earnings:skill==='finance.earnings-interpretation'?earnings(input):null,operating:skill==='finance.operating-analysis'?operating(input):null};
 const status=data.asOf&&data.currency&&data.unit&&data.sources.length&&data.periods.length?'succeeded' as const:'blocked' as const;
 if(status==='blocked')gaps.push('F0 save provenance incomplete: a dated, sourced monetary context fact is required for successful artifacts');
 // Guard divisions by tiny nonzero denominators as well as input numbers.
 const finite=(v:unknown):void=>{if(typeof v==='number'&&!Number.isFinite(v))throw new Error('Nonfinite derived value');if(v&&typeof v==='object')for(const x of Object.values(v))finite(x);};finite(result);
 const e=escapeHTML;
 const facts=skill==='finance.data-search'?result.search!:input.facts;
 const html=`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Financial facts</title><style>body{font:14px system-ui;margin:24px;color:#18252b}table{border-collapse:collapse;width:100%}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left;overflow-wrap:anywhere}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body><h1>${e(skill)}</h1><p>User-provided or synthetic facts only. No internet or live coverage. Arithmetic comparisons do not establish causality.</p><p>Metadata summary context fact: ${e(result.contextFactId??'unavailable')}</p><h2>Facts and source locators</h2><table><thead><tr>${['ID / role','Entity / metric','Value / currency / unit','Period / basis / as-of','Source IDs / locator'].map(v=>`<th>${e(v)}</th>`).join('')}</tr></thead><tbody>${facts.map(f=>`<tr><td>${e(f.id)} / ${e(f.role)}</td><td>${e(f.entity)} / ${e(f.metric)}</td><td>${e(f.value)} / ${e(f.currency??(f.monetary?'missing':'not monetary'))} / ${e(f.unit??'missing')}</td><td>${e(f.period??'missing')} / ${e(f.basis??'missing')} / ${e(f.as_of??'missing')}</td><td>${e(f.source_document_ids.join(', '))} / ${e(f.source_locator??'missing')}</td></tr>`).join('')}</tbody></table>${result.earnings?`<h2>Earnings interpretation · prior YoY only</h2><pre>${e(JSON.stringify(result.earnings,null,2))}</pre>`:''}${result.operating?`<h2>Operating reconciliation</h2><pre>${e(JSON.stringify(result.operating,null,2))}</pre>`:''}<h2>Source documents</h2><pre>${e(JSON.stringify(input.sources,null,2))}</pre><h2>Gaps</h2><pre>${e(gaps.join('\n')||'None')}</pre></body></html>`;
 return {status,...result,gaps,html};
}
export type FactOutput=ReturnType<typeof calculate>;
