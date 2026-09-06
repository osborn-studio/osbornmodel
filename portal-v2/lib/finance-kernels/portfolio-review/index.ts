import fixture from './fixture.json';
import {InputSchema, type ReviewInput, type ReviewSkill} from './schema';
import {buildTransactionComps,type TransactionDealInput} from './transaction';
import {diagnosePortfolio} from './diagnosis';
import {scoreDecision} from './review';
export * from './schema';
export const sampleInput:ReviewInput=InputSchema.parse(fixture);
export const escapeHTML=(v:unknown)=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const age=(a:string,b:string)=>(Date.parse(a)-Date.parse(b))/86400000;
function transactions(input:ReviewInput){
 const t=input.transactions;
 const included:TransactionDealInput[]=[],excluded:{id:string;reasons:string[]}[]=[];
 for(const d of t.deals){
  const reasons:string[]=[];
  if(d.stage!==t.stage)reasons.push('stage-mismatch');
  if(d.control_percent===null || d.control_percent<=50 || d.control_percent>100)reasons.push('not-majority-control');
  if(d.equity_value_basis!=='100-percent-equity')reasons.push('incompatible-equity-value-basis');
  if(d.price_source!==t.price_source || !d.price_locator)reasons.push('price-source-mismatch-or-missing');
  if([d.equity_value,d.unaffected_price,d.offer_price].some(n=>n===null||n<=0))reasons.push('missing-or-invalid-price');
  if(d.currency!==input.currency){reasons.push('cross-currency-excluded');if(!d.fx)reasons.push('missing-FX');}
  if(d.fx && (d.fx.from!==d.currency || d.fx.to!==input.currency || age(input.as_of,d.fx.as_of)>t.max_age_days))reasons.push('invalid-or-stale-FX');
  if(d.denominator_currency!==d.currency)reasons.push('denominator-currency-mismatch');
  if(d.denominator_basis!==t.denominator_basis || d.basis!==input.basis || d.period!==input.period || d.denominator_period!==input.period || d.unit!==input.unit || d.denominator_unit!==d.unit)reasons.push('incompatible-basis-period-or-unit');
  if(!d.announced_date || !d.signed_date || !d.completed_date)reasons.push('missing-dates');
  else if(d.announced_date>d.signed_date || d.signed_date>d.completed_date || d.completed_date>input.as_of)reasons.push('invalid-dates');
  if(age(input.as_of,d.as_of)>t.max_age_days || (d.completed_date && age(input.as_of,d.completed_date)>t.max_age_days))reasons.push('stale');
  if([d.assumed_debt,d.cash_acquired,d.enterprise_value,d.revenue,d.ebitda].some(n=>n===null) || (d.revenue??0)<=0 || (d.ebitda??0)<=0 || (d.enterprise_value??0)<=0 || (d.assumed_debt??-1)<0 || (d.cash_acquired??-1)<0)reasons.push('missing-or-invalid-financial-denominator-or-EV');
  if(d.equity_value!==null && d.assumed_debt!==null && d.cash_acquired!==null && d.enterprise_value!==null && Math.abs(d.enterprise_value-(d.equity_value+d.assumed_debt-d.cash_acquired))>1e-8)reasons.push('EV-bridge-mismatch');
  // The pinned kernel requires completed control deals. Never invent closing dates.
  if(d.stage!=='completed')reasons.push('unsupported-stage-for-pinned-kernel');
  if(reasons.length){excluded.push({id:d.id,reasons});continue;}
  included.push({deal_id:d.id,target_name:d.target,classification:'comparable',exclusion_reason:null,currency:d.currency,announcement_date:d.announced_date!,signing_date:d.signed_date!,closing_date:d.completed_date!,control_acquired_percent:d.control_percent!,equity_consideration:d.equity_value!,assumed_debt:d.assumed_debt!,cash_acquired:d.cash_acquired!,target_revenue_ltm:d.revenue!,target_ebitda_ltm:d.ebitda!,unaffected_share_price:d.unaffected_price!,offer_share_price:d.offer_price!,official_source_document_ids:[d.source_document_id]});
 }
 const result=included.length?buildTransactionComps({currency:input.currency,deals:included}):null;
 return {disclosure:t,deals:input.transactions.deals,included:result?.included_deals??[],excluded,statistics:result?.statistics??null,sample_size:included.length,excluded_size:excluded.length,benchmark_statistic:'median',range:'min–max; p25/p75 use linear interpolation at (n−1)p',currency:input.currency,unit:input.unit};
}
function tickerCurrency(ticker:string):string|null {
 if(/^\d{6}\.(SH|SZ|BJ)$/.test(ticker))return 'CNY';
 if(/^\d{4,5}\.HK$/.test(ticker))return 'HKD';
 if(/^[A-Z]{1,5}(?:-[A-Z]|\.[AB])?$/.test(ticker) && !/\.(T|KS|KQ|TW|TWO)$/.test(ticker))return 'USD';
 return null;
}
function portfolio(input:ReviewInput){
 const prices:Record<string,number|null>=Object.create(null),gaps:string[]=[],excluded:string[]=[];
 const positions=input.portfolio.positions.filter(p=>{
  const currency=tickerCurrency(p.ticker);
  if(!currency){excluded.push(p.ticker);gaps.push(`${p.ticker}: unsupported-ticker`);return false;}
  if(currency!==p.currency || p.unit!=='units'){excluded.push(p.ticker);gaps.push(`${p.ticker}: position-currency-or-unit-mismatch`);return false;}
  const q=input.portfolio.quotes.find(q=>q.ticker===p.ticker);
  const reason=!q?'missing-quote':q.currency!==p.currency||q.unit!==p.unit||q.basis!==p.basis?'quote-basis-currency-or-unit-mismatch':q.as_of!==input.as_of||q.period!==p.period?'stale-or-period-mismatched-quote':q.price===null||q.price<=0?'missing-or-invalid-price':null;
  if(reason){if(p.shares>0&&!p.closed_at)gaps.push(`${p.ticker}: ${reason}`);prices[p.ticker]=null;}else prices[p.ticker]=q!.price;
  return true;
 });
 const result=diagnosePortfolio(positions,prices);
 // Upstream defines a zero-cost percentage as zero; normalized contract makes it unavailable.
 const currencies=Object.fromEntries(Object.entries(result.currencies).map(([c,b])=>[c,{...b,positions:b.positions.map(p=>({...p,unrealizedPct:p.avgCost===0?null:p.unrealizedPct})),quotedUnrealizedPnl:b.positions.reduce((s,p)=>s+(p.unrealizedPnl??0),0),realizedPnl:positions.filter(p=>p.currency===c).reduce((s,p)=>s+p.realized_pnl,0),valueScope:'quoted-open-positions-only',concentrationScope:'quoted-market-value-only'}]));
 return {...result,currencies,unsupportedTickers:excluded,gaps,ignoredClosedOrZero:input.portfolio.positions.filter(p=>p.closed_at||p.shares===0).map(p=>p.ticker),provenance:input.portfolio};
}
function review(input:ReviewInput){
 const {decision,bars,facts}=input.review;
 const tz={A:'Asia/Shanghai',HK:'Asia/Hong_Kong',US:'America/New_York'}[decision.market];
 const date=new Date(decision.decided_at).toLocaleDateString('en-CA',{timeZone:tz});
 const baseIndex=bars.findIndex(b=>b.time>=date);
 const compatible=(b:typeof bars[number])=>b.currency===decision.currency&&b.basis===decision.basis&&b.unit===decision.unit;
 const base=bars[baseIndex];
 const windows=Object.fromEntries(([5,20,60] as const).map(n=>{
  const slice=baseIndex<0?[]:bars.slice(baseIndex,baseIndex+n+1);
  const reason=decision.currency!=={A:'CNY',HK:'HKD',US:'USD'}[decision.market] || decision.unit!=='units'?'decision-market-currency-or-unit-mismatch':!base?'missing-base-observation':base.close===null||base.close<=0?'invalid-base-price':slice.length<n+1?'insufficient-observations':slice.some(b=>!compatible(b) || b.period!==b.time || b.as_of<b.time)?'incompatible-basis-currency-or-unit':slice.some(b=>b.close===null||b.close<=0)?'invalid-outcome-price':null;
  return [`${n}d`,{value:reason?null:((slice[n].close!-base.close!)/base.close!)*100,status:reason?'unavailable':'available',reason,observations:slice.length}];
 })) as Record<'5d'|'20d'|'60d',{value:number|null;status:string;reason:string|null;observations:number}>;
 // Invoke the unchanged kernel only with validated observations; invalid later windows stay unavailable.
 const validBars=baseIndex<0?[]:bars.slice(baseIndex).slice(0,windows['60d'].status==='available'?61:windows['20d'].status==='available'?21:windows['5d'].status==='available'?6:0);
 const scored=validBars.length?scoreDecision(decision,validBars.map(b=>({time:b.time,close:b.close!}))):null;
 return {decision_snapshot:structuredClone(decision),outcome_facts:structuredClone(facts),outcome_bars:structuredClone(bars),base_date:base?.time??null,windows,hit:scored?.hit??null,score:scored?.score??null,confidence_bucket:decision.confidence===null?null:`${Math.min(Math.floor(decision.confidence/20),4)*20}-${Math.min(Math.floor(decision.confidence/20),4)*20+20}`,record_kind:'separate-review',window_policy:'5/20/60 supplied trading observations after the first exchange-local decision-date bar; caller is responsible for completeness, no calendar-day or causal inference'};
}
export function sourceReferences(i:ReviewInput){return i.sources.map(s=>({id:s.id,title:s.title,locator:s.locator}));}
export function dataContext(i:ReviewInput){return {asOf:i.as_of,currency:i.currency,unit:i.unit,periods:[i.period],sources:sourceReferences(i)};}
export function calculate(raw:ReviewInput,skill:ReviewSkill){
 const input=InputSchema.parse(raw);
 const tx=skill==='equity.transaction-comps'?transactions(input):null,p=skill==='finance.portfolio-diagnosis'?portfolio(input):null,r=skill==='finance.investment-review'?review(input):null;
 const gaps=[...(tx?.excluded.flatMap(d=>d.reasons.map(reason=>`${d.id}: ${reason}`))??[]),...(p?.gaps??[]),...(r?Object.entries(r.windows).filter(([,w])=>w.reason).map(([key,w])=>`${key}: ${w.reason}`):[])];
 const limitations=['Only supplied synthetic or user-provided records; no live coverage.','No investment recommendations, trade instructions, allocation advice or causal claims.','Transaction comparisons use completed majority-control deals, 100% equity value and matching LTM basis only; cross-currency deals remain excluded even with FX provenance.','Portfolio totals and concentration apply only within each currency and quoted subset; missing values are unavailable.','Review windows count supplied observations, not calendar days. Prior decision is retained unchanged; outcomes do not establish causality.'];
 const summary={samples:tx?.sample_size??0,excluded:tx?.excluded_size??p?.unsupportedTickers.length??0,positions:p?Object.values(p.currencies).reduce((s,b)=>s+b.openPositions,0):0,availableWindows:r?Object.values(r.windows).filter(w=>w.status==='available').length:0};
 const result={status:'succeeded' as const,coverage:input.coverage,transactions:tx,portfolio:p,review:r,summary,gaps,limitations};
 const check=(v:unknown):void=>{if(typeof v==='number'&&!Number.isFinite(v))throw Error('Nonfinite output');if(v&&typeof v==='object')Object.values(v).forEach(check);};check(result);
 const html=`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Portfolio and review</title><style>body{font:14px system-ui;margin:24px}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body><h1>${escapeHTML(skill)}</h1><p>${escapeHTML(input.coverage)}</p><h2>Limitations</h2><pre>${escapeHTML(limitations.join('\n'))}</pre><h2>Result and data gaps</h2><pre>${escapeHTML(JSON.stringify(result,null,2))}</pre><h2>Source documents and visible locators</h2><pre>${escapeHTML(JSON.stringify(input.sources,null,2))}</pre></body></html>`;
 return {...result,html};
}
export type ReviewOutput=ReturnType<typeof calculate>;
