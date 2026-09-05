import { expect, it } from 'vitest';
import { calculate, sampleInput, InputSchema } from '@/lib/finance-kernels/financial-facts';
it('searches only supplied facts using bounded text and exact filters', () => {
 const input = structuredClone(sampleInput); input.query.text = 'revenue'; input.query.filters.role = 'actual';
 const out = calculate(input, 'finance.data-search');
 expect(out.search?.map(f => f.id)).toEqual(['revenue-actual']);
 expect(out.coverage).toBe('supplied-facts-only');
 expect(out.html).toContain('Synthetic statement p. 1');
});
it('separates actual, prior and consensus; no consensus means surprise unavailable', () => {
 const input = structuredClone(sampleInput); delete input.earnings.metrics[0].consensus;
 const row = calculate(input, 'finance.earnings-interpretation').earnings!.metrics[0];
 expect(row.surprise).toBe('unavailable'); expect(row.actual_vs_prior.absolute_delta).toBe(20);
 expect(row.actual_vs_estimate.absolute_delta).toBeNull();
});
it('rejects unknown properties and nonfinite values', () => {
 expect(InputSchema.safeParse({...sampleInput, live:true}).success).toBe(false);
 const input = structuredClone(sampleInput); input.facts[0].value=Infinity;
 expect(InputSchema.safeParse(input).success).toBe(false);
});
it.each(['currency','unit','basis','period'] as const)('does not compare %s mismatches', field => {
 const input=structuredClone(sampleInput); const f=input.facts.find(f=>f.role==='consensus')!;
 Object.assign(f,{[field]:{currency:'EUR',unit:'billions',basis:'adjusted',period:'2026Q1'}[field]});
 const row=calculate(input,'finance.earnings-interpretation').earnings!.metrics[0];
 expect(row.surprise).toBe('unavailable');expect(row.actual_vs_estimate.absolute_delta).toBeNull();expect(row.actual_vs_estimate.reason).toContain('mismatch');
});
it('prior must be the immediately preceding same fiscal quarter or FY; zero prior has no percentage',()=>{
 const input=structuredClone(sampleInput),prior=input.facts[1];prior.period='FY2025';
 expect(calculate(input,'finance.earnings-interpretation').earnings!.metrics[0].actual_vs_prior.reason).toBe('period-mismatch');
 prior.period='2025Q2';prior.value=0;
 expect(calculate(input,'finance.earnings-interpretation').earnings!.metrics[0].actual_vs_prior).toMatchObject({absolute_delta:120,pct_delta:null,reason:'zero-prior'});
});
it('actual is optional, prior is never substituted for consensus, roles and identities are enforced',()=>{
 const input=structuredClone(sampleInput);delete input.earnings.metrics[0].actual;
 const row=calculate(input,'finance.earnings-interpretation').earnings!.metrics[0];expect(row.actual).toBeNull();expect(row.surprise).toBe('unavailable');expect(row.actual_vs_prior.absolute_delta).toBeNull();
 input.earnings.metrics[0].actual='revenue-prior';expect(InputSchema.safeParse(input).success).toBe(false);
 input.earnings.metrics[0].actual='revenue-actual';input.earnings.metrics[0].consensus='income';expect(InputSchema.safeParse(input).success).toBe(false);
});
it.each(['currency','unit','basis','period','entity'] as const)('cash conversion degrades on %s mismatch',field=>{
 const input=structuredClone(sampleInput);Object.assign(input.facts.find(f=>f.id==='cash')!,{[field]:{currency:'EUR',unit:'billions',basis:'adjusted',period:'2025Q2',entity:'Other issuer'}[field]});
 expect(calculate(input,'finance.earnings-interpretation').earnings!.cash_conversion).toMatchObject({status:'incomparable',ratio:null});
});
it('cash conversion missing, zero NI and independent ratio',()=>{
 const input=structuredClone(sampleInput);
 expect(calculate(input,'finance.earnings-interpretation').earnings!.cash_conversion.ratio).toBe(1.2);
 input.facts.find(f=>f.id==='income')!.value=0;
 expect(calculate(input,'finance.earnings-interpretation').earnings!.cash_conversion).toMatchObject({ratio:null,reason:'zero-net-income'});
 delete input.earnings.cash_conversion.net_income;
 expect(calculate(input,'finance.earnings-interpretation').earnings!.cash_conversion.reason).toBe('missing-inputs');
});
it('reconciles explicit volume/price/mix/other, reports gaps and keeps claims distinct',()=>{
 const input=structuredClone(sampleInput);let out=calculate(input,'finance.operating-analysis').operating!;
 expect(out).toMatchObject({derived_total:120,absolute_gap:0,reconciliation_status:'reconciled'});
 expect(out.management_claims[0].classification).toBe('management-claim');expect(out.analyst_inferences[0].classification).toBe('analyst-inference');
 input.facts.find(f=>f.id==='volume')!.value=60;
 out=calculate(input,'finance.operating-analysis').operating!;expect(out).toMatchObject({derived_total:110,absolute_gap:10,reconciliation_status:'unreconciled'});
 input.operating.drivers.pop();out=calculate(input,'finance.operating-analysis').operating!;expect(out).toMatchObject({derived_total:null,reconciliation_status:'unavailable',missing_driver_keys:['other']});
});
it.each(['currency','unit','basis','period'] as const)('operating does not reconcile a %s mismatch',field=>{
 const input=structuredClone(sampleInput);Object.assign(input.facts.find(f=>f.id==='volume')!,{[field]:{currency:'EUR',unit:'billions',basis:'adjusted',period:'2025Q2'}[field]});
 expect(calculate(input,'finance.operating-analysis').operating!).toMatchObject({reconciliation_status:'unavailable',derived_total:null});
});
it('uses caller tolerance and never double counts a driver fact',()=>{
 const input=structuredClone(sampleInput);input.facts.find(f=>f.id==='other')!.value=.1;
 expect(calculate(input,'finance.operating-analysis').operating!.reconciliation_status).toBe('reconciled');
 input.operating.tolerance_ratio=0;expect(calculate(input,'finance.operating-analysis').operating!.reconciliation_status).toBe('unreconciled');
 input.operating.drivers[0].fact_id='price';expect(InputSchema.safeParse(input).success).toBe(false);
});
it('surfaces all metadata gaps and escapes HTML at every output boundary',()=>{
 const input=structuredClone(sampleInput);const f=input.facts[0];f.entity='<script>alert(1)</script>';f.source_locator='<img src=x onerror=alert(1)>';f.unit=null;f.currency=null;f.period=null;f.basis=null;f.as_of=null;f.source_document_ids=[];
 const out=calculate(input,'finance.data-search');for(const k of ['unit','currency','period','basis','as_of','source_document_ids'])expect(out.gaps.join(' ')).toContain(k);
 expect(out.html).toContain('&lt;script&gt;');expect(out.html).not.toContain('<script>');expect(out.html).not.toContain('<img');
 expect(out.search![0].source_locator).toBeTruthy();
});
it('enforces collection, unknown nested field and source reference boundaries',()=>{
 for(const input of [{...sampleInput,facts:Array(129).fill(sampleInput.facts[0])},{...sampleInput,query:{...sampleInput.query,fetch:'https://example.com'}},{...sampleInput,sources:[]},{...sampleInput,query:{...sampleInput.query,text:'x'.repeat(161)}}])expect(InputSchema.safeParse(input).success).toBe(false);
});
it('search filters cover every normalized dimension and input changes alter results',()=>{
 const input=structuredClone(sampleInput);input.query.filters={entity:'Synthetic Industrial Co',metric:'revenue',role:'actual',currency:'USD',unit:'millions',period:'2026Q2',basis:'GAAP-quarter',source_document_id:'synthetic',as_of:'2026-08-20'};
 expect(calculate(input,'finance.data-search').search).toHaveLength(1);input.query.filters.currency='EUR';expect(calculate(input,'finance.data-search').search).toHaveLength(0);
 input.facts[0].value=130;expect(calculate(input,'finance.earnings-interpretation').earnings!.metrics[0].actual_vs_prior.absolute_delta).toBe(30);
});
