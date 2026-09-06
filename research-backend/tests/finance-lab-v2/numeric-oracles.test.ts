import { describe, expect, it } from 'vitest';
import { computeResearchAnalytics } from '../../src/finance-lab-v2/analytics';
import type { Fact } from '../../src/finance-lab-v2/evidence';
import type { ResearchSkillId } from '../../src/finance-lab-v2/methods';
let sequence = 0;
function f(metric: string, value: number, extra: Partial<Fact> = {}): Fact {
  return { id: `f${sequence++}`, entity: 'DEMO', metric, value, period: 'FY2025', unit: 'million', currency: 'USD', basis: 'annual GAAP', role: 'actual', evidence: [], provenanceCheck: 'exact-span-only', review: 'pending-ai-review', ...extra };
}
const prior = { role: 'prior' as const, period: 'FY2024' };
const comparison = { comparisonPeriod: 'FY2024' };
function value(skill: ResearchSkillId, facts: Fact[], metric: string, period?: string) {
  return computeResearchAnalytics(skill, facts).find(c => c.metric === metric && (!period || c.period === period));
}
describe('bounded candidate numerical oracles', () => {
  it('company growth, prior margins and underlying profit respond to disclosed adjustments', () => {
    const facts = [f('revenue',100,prior),f('operating_income',10,prior),f('revenue',120,comparison),f('operating_income',18,comparison),f('operating_nonrecurring_gain',10)];
    expect(value('equity.stock-analysis',facts,'operating_margin','FY2024')?.value).toBe(.1);
    expect(value('equity.stock-analysis',facts,'operating_income_growth')?.value).toBe(.8);
    expect(value('equity.stock-analysis',facts,'revenue_growth')?.value).toBe(.2);
    expect(value('equity.stock-analysis',facts,'underlying_operating_income')?.value).toBe(8);
    expect(value('equity.stock-analysis',facts,'underlying_operating_margin')?.value).toBeCloseTo(8/120);
  });
  it('diligence uses explicit receivable aging and subsequent collection premises', () => {
    const facts = [f('revenue',90,prior),f('revenue',100,comparison),f('receivables',20,prior),f('receivables',40,comparison),f('overdue_fraction',.5,{unit:'ratio',currency:'XXX'}),f('overdue_receivables',20),f('subsequent_collections',18)];
    expect(value('research.diligence-report',facts,'revenue_growth')?.value).toBeCloseTo(1/9);
    expect(value('research.diligence-report',facts,'receivables_growth')?.value).toBe(1);
    expect(value('research.diligence-report',facts,'overdue')?.value).toBe(20);
    expect(value('research.diligence-report',facts,'remaining_overdue')?.value).toBe(2);
  });
  it('initiating forecast growth is not relabeled actual growth', () => {
    const facts = [f('revenue',100),f('revenue',110,{role:'forecast',period:'FY2026',comparisonPeriod:'FY2025'})];
    expect(value('research.initiating-coverage',facts,'forecast_growth')?.value).toBe(.1);
    facts[1].value=95;
    expect(value('research.initiating-coverage',facts,'forecast_growth')?.value).toBe(-.05);
  });
  it('earnings gross margin, underlying margin and EPS prior growth remain separate from consensus', () => {
    const facts = [f('revenue',120),f('gross_profit',54),f('gross_margin',.42,{role:'consensus',unit:'ratio',currency:'XXX'}),f('gross_nonrecurring_credit',12),f('eps',1,prior),f('eps',1.2,comparison)];
    expect(value('research.earnings-commentary',facts,'gross_margin')?.value).toBe(.45);
    expect(value('research.earnings-commentary',facts,'gross_margin:consensus_delta_pp')?.value).toBeCloseTo(3);
    expect(value('research.earnings-commentary',facts,'underlying_gross_margin')?.value).toBe(.35);
    expect(value('research.earnings-commentary',facts,'eps:prior_growth')?.value).toBeCloseTo(.2);
    expect(value('research.earnings-commentary',facts,'eps:consensus_delta')?.status).toBe('unavailable');
  });
  it('event order size compares to the explicitly named prior revenue, not recognized sales', () => {
    expect(value('research.event-commentary',[f('firm_order_value',20,comparison),f('revenue',100,prior)],'order_vs_prior_revenue')?.value).toBe(.2);
  });
  it('industry gaps count only qualified capacity and explicitly usable inventory', () => {
    const facts=[f('demand',120),f('qualified_capacity',100),f('usable_inventory',10),f('installed_capacity',40)];
    expect(value('research.industry-deep-report',facts,'near_term_gap')?.value).toBe(10);
    facts[1].value=140;
    expect(value('research.industry-deep-report',facts,'potential_excess')?.value).toBe(30);
    expect(value('research.industry-deep-report',facts.filter(x=>x.metric!=='usable_inventory'),'near_term_gap')?.status).toBe('unavailable');
    expect(value('research.industry-onepager',[f('feedstock',100),f('licensed_processing_capacity',80)],'processing_gap')?.value).toBe(20);
    expect(value('research.industry-onepager',[f('feedstock',100),f('licensed_processing_capacity',120)],'capacity_surplus')?.value).toBe(20);
    const commentary=[f('demand',80),f('qualified_capacity',60),f('usable_inventory',0),f('qualified_capacity_addition',30)];
    expect(value('research.industry-commentary',commentary,'qualified_gap')?.value).toBe(20);
    expect(value('research.industry-commentary',commentary,'qualified_surplus')?.value).toBe(10);
  });
  it('serial throughput, parallel additions and qualified yields obey a declared one-to-one system', () => {
    const c=(metric:string,n:number,extra:Partial<Fact>={})=>f(metric,n,{basis:'one-to-one-serial:DEMO',unit:'finished-units/year',currency:'XXX',...extra});
    const facts=[c('serial_capacity:A',150),c('serial_capacity:B',80),c('serial_capacity:C',120),c('demand',100)];
    expect(value('research.value-chain-report',facts,'throughput')?.value).toBe(80);
    expect(value('research.value-chain-report',facts,'gap')?.value).toBe(20);
    expect(value('research.value-chain-report',[...facts,c('parallel_capacity:B',40)],'throughput')?.value).toBe(120);
    expect(value('research.value-chain-report',[...facts,c('parallel_capacity:B',40)],'gap')?.value).toBe(0);
    const yielded=[c('serial_capacity:A',150),c('serial_capacity:C',150),c('installed_capacity:B',120),c('qualified_yield:B',.5,{unit:'ratio'}),c('demand',100)];
    expect(value('research.value-chain-report',yielded,'effective_capacity')?.value).toBe(60);
    expect(value('research.value-chain-report',yielded,'gap')?.value).toBe(40);
    expect(value('research.value-chain-report',facts.map(x=>({...x,basis:'unstated conversion'})),'throughput')?.status).toBe('unavailable');
  });
  it('theme exposure uses each entity denominator and policy headroom is bounded arithmetic only', () => {
    const theme=[f('segment_revenue',40),f('revenue',100),f('segment_revenue',10,{entity:'B'}),f('revenue',200,{entity:'B'})];
    expect(value('research.thematic-report',theme,'segment_exposure')?.value).toBe(.4);
    theme[0].value=4;
    expect(value('research.thematic-report',theme,'segment_exposure')?.value).toBe(.04);
    const policy=[f('policy_threshold:§2',100,{role:'policy',period:'v1',entity:'Authority'}),f('policy_threshold:§2',80,{role:'policy',period:'v2',entity:'Authority'}),f('policy_capacity',90,{comparisonPeriod:'v2'})];
    expect(value('research.policy-report',policy,'threshold_change')?.value).toBe(-20);
    expect(value('research.policy-report',policy,'above_new_threshold')?.value).toBe(10);
  });
  it('macro separates declared cross-period percentage point changes from same-period vintages', () => {
    const facts=[f('gdp',2,{...prior,unit:'percent',currency:'XXX'}),f('gdp',1,{...comparison,unit:'percent',currency:'XXX'}),f('cpi',3,{...prior,unit:'percent',currency:'XXX'}),f('cpi',4,{...comparison,unit:'percent',currency:'XXX'}),f('scenario_weight:base',.7,{unit:'ratio',currency:'XXX'}),f('scenario_weight:stress',.3,{unit:'ratio',currency:'XXX'})];
    expect(value('research.macro-report',facts,'gdp:prior_delta')).toMatchObject({value:-1,unit:'percentage-points'});
    expect(value('research.macro-report',facts,'cpi:prior_delta')?.value).toBe(1);
    expect(value('research.macro-report',facts,'scenario_weight_total')?.value).toBe(1);
  });
  it('strategy recomputes declared ordinal research scores and never fills missing criteria with zero', () => {
    const score=(entity:string,metric:string,n:number)=>f(metric,n,{entity,basis:'user-rubric-1',unit:metric==='liquidity_eligible'?'boolean':'score-1-5-higher-better',currency:'XXX'});
    const weights=[f('demand_weight',.5,{entity:'rubric',basis:'user-rubric-1',unit:'ratio',currency:'XXX'}),f('valuation_weight',.5,{entity:'rubric',basis:'user-rubric-1',unit:'ratio',currency:'XXX'})];
    const facts=[score('A','demand_score',4),score('A','valuation_score',2),score('A','liquidity_eligible',1),score('B','demand_score',3),score('B','valuation_score',4),score('B','liquidity_eligible',1),...weights];
    expect(value('research.industry-strategy',facts,'weighted_research_score')?.value).toBe(3);
    weights[0].value=.8;weights[1].value=.2;
    expect(value('research.industry-strategy',facts,'weighted_research_score')?.value).toBeCloseTo(3.6);
    expect(value('research.industry-strategy',facts.filter(x=>!(x.entity==='A'&&x.metric==='valuation_score')),'weighted_research_score')?.status).toBe('unavailable');
  });
  it('does not infer prior comparisons, select duplicates, or divide growth by a nonpositive base', () => {
    for(const facts of [[f('revenue',120),f('revenue',100,prior)],[f('revenue',120,comparison),f('revenue',0,prior)],[f('revenue',120,comparison),f('revenue',-100,prior)],[f('revenue',120,comparison),f('revenue',100,prior),f('revenue',110,prior)]]) expect(value('equity.stock-analysis',facts,'revenue_growth')?.status).toBe('unavailable');
    const facts=[f('revenue',120,comparison),f('revenue',100,{...prior,currency:'CNY'})];
    expect(value('equity.stock-analysis',facts,'revenue_growth')?.status).toBe('unavailable');
  });
  it('rejects impossible aging and settlement fractions instead of clipping away evidence problems', () => {
    expect(value('research.diligence-report',[f('receivables',40),f('overdue_fraction',1.2,{unit:'ratio',currency:'XXX'})],'overdue')?.status).toBe('unavailable');
    expect(value('research.diligence-report',[f('overdue_receivables',20),f('subsequent_collections',21)],'remaining_overdue')?.status).toBe('unavailable');
  });
  it('does not mix supply units or turn a negative demand input into zero gap', () => {
    expect(value('research.industry-onepager',[f('feedstock',100,{unit:'input-tonnes'}),f('licensed_processing_capacity',120,{unit:'output-tonnes'})],'capacity_surplus')?.status).toBe('unavailable');
    expect(value('research.industry-deep-report',[f('demand',-20),f('qualified_capacity',100),f('usable_inventory',10)],'near_term_gap')?.status).toBe('unavailable');
  });
  it('fails closed on competing chain capacities, invalid yield and missing stage inputs', () => {
    const c=(metric:string,n:number,extra:Partial<Fact>={})=>f(metric,n,{basis:'one-to-one-serial:DEMO',unit:'units',currency:'XXX',...extra});
    for(const additional of [[c('serial_capacity:B',80),c('serial_capacity:B',90)],[c('installed_capacity:B',120)],[c('installed_capacity:B',120),c('qualified_yield:B',1.1,{unit:'ratio'})],[c('parallel_capacity:B',40)]]) expect(value('research.value-chain-report',[c('serial_capacity:A',150),...additional,c('demand',100)],'throughput')?.status).toBe('unavailable');
  });
  it('does not fabricate theme exposures with a nonpositive or smaller total denominator', () => {
    for(const revenue of [0,-10,20]) expect(value('research.thematic-report',[f('segment_revenue',40),f('revenue',revenue)],'segment_exposure')?.status).toBe('unavailable');
  });
  it('does not compare numeric thresholds across authorities or measurement bases', () => {
    const facts=[f('policy_threshold:§2',100,{role:'policy',period:'v1',entity:'AuthorityA'}),f('policy_threshold:§2',80,{role:'policy',period:'v2',entity:'AuthorityB'}),f('policy_capacity',90,{comparisonPeriod:'v2'})];
    expect(computeResearchAnalytics('research.policy-report',facts).filter(c=>c.metric==='threshold_change').every(c=>c.status==='unavailable')).toBe(true);
    expect(computeResearchAnalytics('research.policy-report',facts).filter(c=>c.metric==='above_new_threshold').every(c=>c.status==='unavailable')).toBe(true);
  });
  it('rejects missing weights, ineligible candidates and changed macro basis', () => {
    const s=[f('demand_score',4,{unit:'score-1-5-higher-better',currency:'XXX'}),f('valuation_score',2,{unit:'score-1-5-higher-better',currency:'XXX'}),f('liquidity_eligible',0,{unit:'boolean',currency:'XXX'}),f('demand_weight',.5,{unit:'ratio',currency:'XXX'}),f('valuation_weight',.5,{unit:'ratio',currency:'XXX'})];
    expect(value('research.industry-strategy',s,'weighted_research_score')?.status).toBe('unavailable');
    s[2].value=1;s[4].value=.7;
    expect(value('research.industry-strategy',s,'weighted_research_score')?.status).toBe('unavailable');
    expect(value('research.macro-report',[f('gdp',1,{...comparison,unit:'percent',basis:'YoY'}),f('gdp',2,{...prior,unit:'percent',basis:'QoQ'})],'gdp:prior_delta')?.status).toBe('unavailable');
  });
});
