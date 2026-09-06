import { enumeration, fail, list, record, text, unique, type Fact } from './evidence';
import { RESEARCH_METHODS, type ResearchSkillId } from './methods';
import type { ComputedEvidence } from './analytics';

export const RESEARCH_LIMITATIONS = [
  'Supplied-source research, not autonomous retrieval or live data.',
  'AI evidence review is fallible and is not human verification or source authentication.',
  'Draft pending human review; no trade, approval, publication or monitoring action.',
  'JSON and escaped HTML only. No native DOCX, XLSX or guaranteed one-page pagination.',
  'Reopen reuses retained output; regeneration is a new stochastic run, not byte-identical replay.',
  'Provider runtime location requires an external cloud receipt; this engine does not prove hosting.',
] as const;

export interface AnalyticalItem {
  id: string; kind: string; statement: string; label: 'fact' | 'inference' | 'assumption';
  factIds: string[]; calculationIds: string[]; assumptionIds: string[]; counterevidenceFactIds: string[];
  falsifier: string; availability: 'available' | 'unavailable'; missingEvidence: string[];
}
export interface Assumption { id: string; statement: string; origin: 'user-provided' | 'analyst-hypothesis'; factIds: string[] }
export interface AnalyticalDraft { items: AnalyticalItem[]; assumptions: Assumption[]; missingEvidence: string[] }
export type AiVerdict = 'supported' | 'conflict' | 'uncertain';
export interface AiReview {
  sourceSafety: 'safe' | 'suspected-injection'; sourceWarnings: string[];
  findings: Array<{ targetId: string; verdict: AiVerdict; reason: string; sourceIds: string[] }>;
  rubric: Array<{ kind: string; verdict: 'satisfied' | 'insufficient-evidence' | 'failed'; reason: string }>;
}
export function deriveReviewedState(facts: Fact[], calculations: ComputedEvidence[], analysis: AnalyticalDraft, review: AiReview) {
  const uncertain = new Set(review.findings.filter(f => f.verdict === 'uncertain').map(f => f.targetId));
  const quarantinedFactIds = facts.filter(f => uncertain.has(f.id)).map(f => f.id);
  const reviewedCalculations = calculations.map(c => ({ ...c, aiStatus: (c.status === 'unavailable' ? 'unavailable' : uncertain.has(c.id) || c.factIds.some(id => uncertain.has(id)) ? 'uncertain' : 'supported') as 'supported' | 'uncertain' | 'unavailable' }));
  const uncertainAssumptions = new Set(analysis.assumptions.filter(a => uncertain.has(a.id) || a.factIds.some(id => uncertain.has(id))).map(a => a.id));
  const reviewedAnalysis = { ...analysis, items: analysis.items.map(item => ({ ...item, aiStatus: (item.availability === 'unavailable' ? 'unavailable' : review.rubric.find(r => r.kind === item.kind)?.verdict !== 'satisfied' || uncertain.has(item.id) || [...item.factIds, ...item.counterevidenceFactIds].some(id => uncertain.has(id)) || item.assumptionIds.some(id => uncertainAssumptions.has(id)) || item.calculationIds.some(id => reviewedCalculations.find(c => c.id === id)?.aiStatus !== 'supported') ? 'uncertain' : 'supported') as 'supported' | 'uncertain' | 'unavailable' })) };
  return { quarantinedFactIds, calculations: reviewedCalculations, analysis: reviewedAnalysis };
}
export function strings(value: unknown, field: string, min = 0, max = 60): string[] {
  return list(value, field, min, max).map(item => text(item, field, 1200));
}
function refs(value: unknown, known: string[], field: string, min = 0): string[] {
  const result = strings(value, field, min);
  unique(result, field);
  if (result.some(id => !known.includes(id))) fail('UNKNOWN_REFERENCE', `${field} points outside this run`);
  return result;
}
export function validateAnalysis(value: unknown, skill: ResearchSkillId, facts: Fact[], calculations: ComputedEvidence[]): AnalyticalDraft {
  const output = record(value, ['items', 'assumptions', 'missingEvidence'], 'analysis');
  const factIds = facts.map(f => f.id);
  const assumptions = list(output.assumptions, 'assumptions', 0, 20).map(raw => {
    const assumption = record(raw, ['id', 'statement', 'origin', 'factIds'], 'assumption');
    return { id: text(assumption.id, 'assumption.id', 80), statement: text(assumption.statement, 'assumption.statement', 1500),
      origin: enumeration(assumption.origin, ['user-provided', 'analyst-hypothesis'] as const, 'assumption.origin'), factIds: refs(assumption.factIds, factIds, 'assumption.factIds') };
  });
  unique(assumptions.map(a => a.id), 'assumptions');
  const obligations: readonly string[] = RESEARCH_METHODS[skill].obligations;
  const items = list(output.items, 'items', obligations.length, obligations.length).map(raw => {
    const item = record(raw, ['id', 'kind', 'statement', 'label', 'factIds', 'calculationIds', 'assumptionIds', 'counterevidenceFactIds', 'falsifier', 'availability', 'missingEvidence'], 'analysis.item');
    const availability = enumeration(item.availability, ['available', 'unavailable'] as const, 'availability');
    const result = {
      id: text(item.id, 'item.id', 80), kind: enumeration(item.kind, obligations, 'item.kind'), statement: text(item.statement, 'item.statement', skill === 'research.industry-onepager' ? 1000 : 3000),
      label: enumeration(item.label, ['fact', 'inference', 'assumption'] as const, 'item.label'), factIds: refs(item.factIds, factIds, 'item.factIds', availability === 'available' ? 1 : 0),
      calculationIds: refs(item.calculationIds, calculations.map(c => c.id), 'item.calculationIds'),
      assumptionIds: refs(item.assumptionIds, assumptions.map(a => a.id), 'item.assumptionIds'),
      counterevidenceFactIds: refs(item.counterevidenceFactIds, factIds, 'counterevidenceFactIds'), falsifier: text(item.falsifier, 'falsifier', 1200),
      availability, missingEvidence: strings(item.missingEvidence, 'missingEvidence', availability === 'unavailable' ? 1 : 0),
    };
    if (result.label === 'assumption' && !result.assumptionIds.length) fail('MISSING_ASSUMPTION', 'An assumption item must identify its explicit assumptions');
    if (result.label === 'inference' && !result.counterevidenceFactIds.length && !result.missingEvidence.length) fail('MISSING_COUNTEREVIDENCE', 'An inference needs counterevidence or an explicit evidence gap');
    // Only explicit machine references, not arbitrary numbers or their meaning.
    const declared = new Set([...result.factIds,...result.counterevidenceFactIds,...result.calculationIds]);
    for (const prose of [result.statement,result.falsifier,...result.missingEvidence]) {
      const explicit = prose.match(/(?<![A-Za-z0-9_-])(?:calc-[A-Za-z0-9_-]+|f[0-9]+)(?![A-Za-z0-9_-])/g) ?? [];
      if (explicit.some(id => !declared.has(id))) fail('UNDECLARED_PROSE_REFERENCE', 'An explicit fact or calculation reference is not declared on its analytical item');
    }
    return result;
  });
  unique(items.map(item => item.kind), 'analytical obligations');
  unique([...factIds, ...assumptions.map(a => a.id), ...items.map(a => a.id), ...calculations.map(c => c.id)], 'all target ids');
  return { items, assumptions, missingEvidence: strings(output.missingEvidence, 'analysis.missingEvidence') };
}
export function collectMissingEvidence(extractionGaps:string[], analysis:AnalyticalDraft, calculations:ComputedEvidence[], review:AiReview):string[] {
  return [...new Set([...extractionGaps,...analysis.missingEvidence,...analysis.items.flatMap(i=>i.missingEvidence),
    ...calculations.filter(c=>c.status==='unavailable').map(c=>`${c.entity} | ${c.period} | ${c.metric}: ${c.reason}`),
    ...review.rubric.filter(r=>r.verdict==='insufficient-evidence').map(r=>`${r.kind}: ${r.reason}`)].map(s=>s.trim()))];
}
export function validateReview(value: unknown, skill: ResearchSkillId, targetIds: string[], sourceIds: string[]): AiReview {
  const input = record(value, ['sourceSafety', 'sourceWarnings', 'findings', 'rubric'], 'review');
  const sourceSafety = enumeration(input.sourceSafety, ['safe', 'suspected-injection'] as const, 'sourceSafety');
  if (sourceSafety !== 'safe') fail('UNTRUSTED_SOURCE_INSTRUCTIONS', 'AI reviewer detected source instructions; review the supplied documents before retrying.');
  const findings = list(input.findings, 'findings', 0, 160).map(raw => {
    const finding = record(raw, ['targetId', 'verdict', 'reason', 'sourceIds'], 'finding');
    return { targetId: text(finding.targetId, 'targetId', 80), verdict: enumeration(finding.verdict, ['supported', 'conflict', 'uncertain'] as const, 'finding.verdict'),
      reason: text(finding.reason, 'finding.reason', 1500), sourceIds: refs(finding.sourceIds, sourceIds, 'finding.sourceIds', 1) };
  });
  unique(findings.map(f => f.targetId), 'review target ids');
  if (targetIds.length !== findings.length || targetIds.some(id => !findings.some(f => f.targetId === id))) fail('INCOMPLETE_REVIEW', 'Independent AI review did not cover every fact, calculation, assumption and analysis item');
  if (findings.some(f => f.verdict === 'conflict')) fail('UNSUPPORTED_CLAIM', 'Independent AI review found an unsupported or conflicting claim. The report was not accepted.');
  const obligations: readonly string[] = RESEARCH_METHODS[skill].obligations;
  const rubric = list(input.rubric, 'rubric', obligations.length, obligations.length).map(raw => {
    const item = record(raw, ['kind', 'verdict', 'reason'], 'rubric');
    return { kind: enumeration(item.kind, obligations, 'rubric.kind'), verdict: enumeration(item.verdict, ['satisfied', 'insufficient-evidence', 'failed'] as const, 'rubric.verdict'), reason: text(item.reason, 'rubric.reason', 1500) };
  });
  unique(rubric.map(r => r.kind), 'rubric kinds');
  if (rubric.some(r => r.verdict === 'failed')) fail('SEMANTIC_RUBRIC_FAILED', 'Independent AI review rejected a task-specific analytical obligation');
  return { sourceSafety, sourceWarnings: strings(input.sourceWarnings, 'sourceWarnings'), findings, rubric };
}
