import type { SourceDocument, SourcePacket } from './evidence';
import { RESEARCH_METHODS, type ResearchSkillId } from './methods';

const docs: Record<string, SourceDocument> = {
  company: { id: 'demo-annual', locator: 'Synthetic DEMO annual disclosure p.1', date: '2026-02-01', text: 'SYNTHETIC BENCHMARK, NOT LIVE DATA. DEMO Systems makes cooling equipment for data centers in Demo Region. FY2025 GAAP revenue was USD 120 million, operating income USD 24 million, net income USD 12 million and operating cash flow USD 18 million. FY2024 GAAP annual revenue was USD 100 million. Service contracts produce recurring maintenance revenue. The largest customer represented 40 percent of FY2025 revenue. Management reports a two-year expansion lead time. No market share or share price is supplied.' },
  contrary: { id: 'demo-counter', locator: 'Synthetic DEMO customer note p.2', date: '2026-02-10', text: 'SYNTHETIC BENCHMARK. DEMO Systems largest customer is testing a competing cooling supplier. Switching requires equipment certification but is possible. The annual disclosure does not establish that the customer is contractually locked in. No final customer decision, governance report, litigation register or independent audit opinion is supplied.' },
  estimates: { id: 'demo-consensus', locator: 'Synthetic prerelease consensus table row 1', date: '2026-01-20', text: 'SYNTHETIC BENCHMARK. Prerelease analyst consensus for DEMO Systems FY2025 GAAP annual revenue was USD 110 million. Consensus is distinct from company guidance. This snapshot predates the release on 2026-02-01. Prior thesis: DEMO growth would remain service-led with operating cash flow at least equal to net income.' },
  forecast: { id: 'demo-forecast', locator: 'Synthetic supplied scenario assumptions p.1', date: '2026-02-12', text: 'SYNTHETIC USER ASSUMPTIONS, NOT ACTUAL RESULTS. For DEMO Systems FY2026 forecasts: bear revenue USD 120 million, base USD 138 million, bull USD 150 million. Bear assumes customer loss offsets new orders; base assumes stable customer retention and gradual expansion; bull assumes successful certification of expanded capacity. No discount rate, share count, enterprise value or target price is supplied.' },
  industry: { id: 'demo-chain', locator: 'Synthetic Demo Region cooling industry memo p.1', date: '2026-02-12', text: 'SYNTHETIC BENCHMARK. Scope is Demo Region liquid-cooling equipment for data centers, FY2025. Upstream heat-exchanger supplier INPUT Co disclosed GAAP annual revenue USD 60 million and one-year expansion lead time. Midstream equipment integrator DEMO Systems disclosed GAAP annual revenue USD 120 million and a two-year expansion lead time. Downstream operator RACK Co buys integrated cooling systems and disclosed a new order subject to certification. Heat exchangers have two qualified substitute suppliers. Integrator certification, not raw material availability, currently delays RACK deployments. These three companies are examples, not a complete market census.' },
  event: { id: 'demo-event', locator: 'Synthetic DEMO event announcement p.1', date: '2026-03-01', text: 'SYNTHETIC BENCHMARK. On 2026-02-28 DEMO Systems announced a certification delay for its expanded cooling line. RACK Co confirmed the related deployment is postponed pending certification. No monetary cost was quantified. On 2026-03-01 DEMO shares fell 4 percent; this coincident return does not establish event causality. Baseline expected certification before deployment in March. The new certification completion date is unknown.' },
  policyOld: { id: 'demo-policy-v1', locator: 'Synthetic policy v1 full supplied clauses', date: '2026-01-01', text: 'SYNTHETIC POLICY v1, authenticity not established. Entire supplied clause set: §1.1 Cooling systems require annual certification. §3.1 Existing installations are exempt. This fictional text is not law.' },
  policyNew: { id: 'demo-policy-v2', locator: 'Synthetic policy v2 full supplied clauses', date: '2026-03-01', text: 'SYNTHETIC POLICY v2, authenticity not established. Entire supplied clause set: §1.1 Cooling systems require quarterly certification. §4.1 New installations must disclose water use. Effective 2026-07-01, subject to final implementation rules. This fictional text is not law.' },
  macroOld: { id: 'demo-macro-initial', locator: 'Synthetic Demo Region initial macro release', date: '2026-01-15', text: 'SYNTHETIC BENCHMARK. Demo Region 2025-Q4 real GDP growth initial vintage: 3.0 percent, quarterly seasonally adjusted annualized. Demo Region December 2025 CPI inflation: 2.5 percent year-on-year, monthly not seasonally adjusted. GDP and CPI have different units of economic meaning and must not be averaged.' },
  macroNew: { id: 'demo-macro-revision', locator: 'Synthetic Demo Region macro revision', date: '2026-02-15', text: 'SYNTHETIC BENCHMARK. Demo Region 2025-Q4 real GDP growth revised vintage: 3.1 percent, quarterly seasonally adjusted annualized. The initial vintage released 2026-01-15 was 3.0 percent. This change is a vintage revision, not quarter-on-quarter growth. No asset-return causal study is supplied.' },
};
const selections: Record<ResearchSkillId, string[]> = {
  'equity.stock-analysis': ['company', 'contrary'],
  'research.company-deep-report': ['company', 'contrary', 'industry'],
  'research.diligence-report': ['company', 'contrary'],
  'research.industry-onepager': ['industry', 'company'],
  'research.industry-deep-report': ['industry', 'company', 'contrary'],
  'research.initiating-coverage': ['company', 'forecast', 'contrary'],
  'research.industry-commentary': ['industry', 'event'],
  'research.earnings-commentary': ['company', 'estimates', 'contrary'],
  'research.event-commentary': ['company', 'event'],
  'research.value-chain-report': ['industry', 'company', 'contrary'],
  'research.thematic-report': ['industry', 'company', 'forecast'],
  'research.policy-report': ['policyOld', 'policyNew', 'industry'],
  'research.macro-report': ['macroOld', 'macroNew'],
  'research.industry-strategy': ['industry', 'company', 'contrary'],
};
export function getResearchSample(skillId: ResearchSkillId): { sampleId: string; packet: SourcePacket } {
  return { sampleId: `finance-research-v2:${skillId}:synthetic-1`, packet: {
    entity: skillId === 'research.macro-report' ? 'Demo Region' : skillId.includes('industry') || skillId.includes('chain') || skillId.includes('thematic') ? 'Demo Region cooling industry' : skillId.includes('policy') ? 'Synthetic cooling policy' : 'DEMO Systems',
    asOf: '2026-03-31', currency: skillId === 'research.macro-report' ? 'XXX' : 'USD',
    question: `${RESEARCH_METHODS[skillId].title}. Analyze only the supplied synthetic evidence; expose every material gap. Horizon: one year. No leverage or allocation decisions; human review required.`,
    documents: selections[skillId].map(key => ({ ...docs[key] })),
  } };
}
