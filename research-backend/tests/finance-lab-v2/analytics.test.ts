import { describe, expect, it } from 'vitest';
import { computeResearchAnalytics } from '../../src/finance-lab-v2/analytics';
import { RESEARCH_METHODS } from '../../src/finance-lab-v2/methods';
import type { Fact } from '../../src/finance-lab-v2/evidence';
import { validatePacket } from '../../src/finance-lab-v2/evidence';

function fact(id: string, metric: string, value: number | string, extra: Partial<Fact> = {}): Fact {
  return { id, entity: 'DEMO', metric, value, period: 'FY2025', unit: 'million', currency: 'USD', basis: 'GAAP annual', role: 'actual',
    evidence: [{ sourceId: 'release', locator: 'p.1', sourceHash: 'a'.repeat(64), quote: String(value), start: 0, end: 1 }], provenanceCheck: 'exact-span-only', review: 'pending-ai-review', ...extra };
}
describe('task-specific deterministic evidence', () => {
  it('reports current-group ambiguity before missing comparison periods independent of order',()=>{
    for(const role of ['actual','forecast'] as const){
      const inputs=[fact('a','revenue',120,{role}),fact('b','revenue',120,{role,comparisonPeriod:'FY2024'}),fact('p','revenue',100,{role:role==='actual'?'prior':'actual',period:'FY2024'})];
      const metric=role==='actual'?'revenue_growth':'forecast_growth';
      const get=(facts:Fact[])=>computeResearchAnalytics('research.initiating-coverage',facts).find(c=>c.metric===metric&&c.period==='FY2025');
      expect(get(inputs)).toMatchObject({status:'unavailable',reason:'ambiguous-inputs',value:null});
      expect(get([...inputs].reverse())).toEqual(get(inputs));
    }
  });
  it('defines exactly fourteen research methods with different analytical obligations', () => {
    expect(Object.keys(RESEARCH_METHODS)).toHaveLength(14);
    expect(new Set(Object.values(RESEARCH_METHODS).map(method => method.obligations.join('|'))).size).toBe(14);
    expect(RESEARCH_METHODS['research.diligence-report'].obligations).toContain('contradiction-register');
  });
  it('computes company margins and cash conversion, responsive to source changes', () => {
    const input = [fact('r', 'revenue', 120), fact('o', 'operating_income', 24), fact('n', 'net_income', 12), fact('c', 'operating_cash_flow', 18)];
    const output = computeResearchAnalytics('research.company-deep-report', input);
    expect(output.find(row => row.metric === 'operating_margin')).toMatchObject({ value: 0.2, factIds: ['o', 'r'] });
    expect(output.find(row => row.metric === 'cash_conversion')).toMatchObject({ value: 1.5 });
    expect(computeResearchAnalytics('research.company-deep-report', [fact('r', 'revenue', 150), ...input.slice(1)]).find(row => row.metric === 'operating_margin')?.value).toBe(0.16);
  });
  it('refuses mixed currency, basis, zero denominators and overflow in calculations', () => {
    for (const extra of [{ currency: 'HKD' }, { basis: 'non-GAAP' }, { value: 0 }]) {
      const rows = computeResearchAnalytics('equity.stock-analysis', [fact('o', 'operating_income', 24), fact('r', 'revenue', 120, extra)]);
      expect(rows.find(row => row.metric === 'operating_margin')).toMatchObject({ value: null, status: 'unavailable' });
    }
    expect(computeResearchAnalytics('equity.stock-analysis', [fact('o', 'operating_income', 1e308), fact('r', 'revenue', 1e-308)]).find(row => row.metric === 'operating_margin')).toMatchObject({ value: null, status: 'unavailable' });
  });
  it('earnings consensus surprise is distinct from guidance, and mismatched periods do not compare', () => {
    const actual = fact('a', 'revenue', 120);
    const consensus = fact('c', 'revenue', 100, { role: 'consensus' });
    expect(computeResearchAnalytics('research.earnings-commentary', [actual, consensus]).find(row => row.metric === 'revenue:consensus_delta')).toMatchObject({ value: 20 });
    expect(computeResearchAnalytics('research.earnings-commentary', [actual, { ...consensus, role: 'guidance' }]).find(row => row.metric === 'revenue:consensus_delta')).toMatchObject({ value: null });
    expect(computeResearchAnalytics('research.earnings-commentary', [actual, { ...consensus, period: 'FY2024' }]).find(row => row.metric === 'revenue:consensus_delta')).toMatchObject({ value: null });
  });
  it('does not select arbitrarily among contradictory financial facts', () => {
    expect(computeResearchAnalytics('equity.stock-analysis', [fact('r1', 'revenue', 120), fact('r2', 'revenue', 130), fact('o', 'operating_income', 24)]).find(row => row.metric === 'operating_margin')).toMatchObject({ value: null, reason: 'ambiguous-inputs' });
  });
  it('macro vintage revisions are separate from cross-period growth', () => {
    const input = [fact('m1', 'GDP', 3, { role: 'prior', period: '2025-Q4', currency: 'XXX', unit: 'percent', basis: 'quarterly SA annualized' }), fact('m2', 'GDP', 3.1, { period: '2025-Q4', currency: 'XXX', unit: 'percent', basis: 'quarterly SA annualized' })];
    expect(computeResearchAnalytics('research.macro-report', input).find(row => row.metric === 'GDP:vintage_revision')?.value).toBeCloseTo(0.1);
  });
  it('policy changes compare clause texts across two supplied versions and retain missing clauses', () => {
    const input = [fact('p1', 'clause:1', 'old rule', { role: 'policy', period: 'v1' }), fact('p2', 'clause:1', 'new rule', { role: 'policy', period: 'v2' }), fact('p3', 'clause:3', 'removed rule', { role: 'policy', period: 'v1' }), fact('p4', 'clause:4', 'added rule', { role: 'policy', period: 'v2' })];
    const rows = computeResearchAnalytics('research.policy-report', input);
    expect(rows.find(row => row.metric === 'clause:1')).toMatchObject({ value: 'changed', factIds: ['p1', 'p2'] });
    expect(rows.find(row => row.metric === 'clause:3')?.value).toBe('removed');
    expect(rows.find(row => row.metric === 'clause:4')?.value).toBe('added');
  });
  it('does not call a post-release or same-day consensus snapshot a surprise', () => {
    const packet = validatePacket({ entity: 'DEMO', asOf: '2026-03-31', currency: 'USD', question: 'Earnings', documents: [{ id: 'release', locator: 'p.1', date: '2026-02-01', text: 'Release.' }, { id: 'estimate', locator: 'p.2', date: '2026-02-02', text: 'Later consensus.' }] });
    const actual = fact('actual', 'revenue', 120);
    const consensus = fact('estimate', 'revenue', 100, { role: 'consensus', evidence: [{ ...actual.evidence[0], sourceId: 'estimate' }] });
    expect(computeResearchAnalytics('research.earnings-commentary', [actual, consensus], packet).find(row => row.metric === 'revenue:consensus_delta')).toMatchObject({ value: null, reason: 'consensus-not-demonstrably-prerelease' });
  });
  it('uses source publication order for policy versions, not arbitrary model extraction order', () => {
    const packet = validatePacket({ entity: 'DEMO', asOf: '2026-03-31', currency: 'USD', question: 'Policy', documents: [{ id: 'old', locator: 'v1', date: '2026-01-01', text: 'Old.' }, { id: 'new', locator: 'v2', date: '2026-03-01', text: 'New.' }] });
    const before = fact('p1', 'clause:1', 'old', { role: 'policy', period: 'v1', evidence: [{ ...fact('x', 'x', 1).evidence[0], sourceId: 'old' }] });
    const added = fact('p2', 'clause:4', 'added', { role: 'policy', period: 'v2', evidence: [{ ...before.evidence[0], sourceId: 'new' }] });
    const rows = computeResearchAnalytics('research.policy-report', [added, before], packet);
    expect(rows.find(row => row.metric === 'clause:4')?.value).toBe('added');
    expect(rows.find(row => row.metric === 'clause:1')?.value).toBe('removed');
  });
  it('preserves the entity on zero actual/exposure coverage', () => {
    const rows = computeResearchAnalytics('research.industry-strategy', [fact('a', 'revenue', 10, { entity: 'A' }), fact('b', 'description', 'unquantified business', { entity: 'B', role: 'qualitative' })]);
    expect(rows.find(row => row.entity === 'B' && row.metric === 'research_coverage_score')).toMatchObject({ value: 0, status: 'calculated' });
  });
  it('filters unrelated consensus periods before checking ambiguity', () => {
    const rows = computeResearchAnalytics('research.earnings-commentary', [fact('a', 'revenue', 120, { period: '2026-Q2' }), fact('c2', 'revenue', 100, { role: 'consensus', period: '2026-Q2' }), fact('c3', 'revenue', 130, { role: 'consensus', period: '2026-Q3' })]);
    expect(rows.find(row => row.metric === 'revenue:consensus_delta')).toMatchObject({ status: 'calculated', value: 20 });
  });
  it('does not guess a cross-period prior when a comparison period is not explicitly declared', () => {
    const rows = computeResearchAnalytics('research.earnings-commentary', [fact('a', 'revenue', 120, { period: '2026-Q2' }), fact('p', 'revenue', 100, { role: 'prior', period: '2025-Q3' })]);
    expect(rows.find(row => row.metric === 'revenue:prior_delta')).toMatchObject({ status: 'unavailable', reason: 'comparison-period-not-declared' });
  });
  it.each([0, -5])('cash conversion with net income %s is economically unavailable, not a signed ratio', income => {
    const rows = computeResearchAnalytics('research.company-deep-report', [fact('c', 'operating_cash_flow', 10), fact('n', 'net_income', income)]);
    expect(rows.find(row => row.metric === 'cash_conversion')).toMatchObject({ status: 'unavailable', value: null, reason: 'nonpositive-net-income-cash-conversion-not-meaningful' });
  });
});
