import { hashValue, type Fact, type RetainedPacket } from './evidence';
import { RESEARCH_METHODS, type ResearchSkillId } from './methods';

export interface ComputedEvidence {
  id: string; metric: string; entity: string; period: string; factIds: string[];
  value: number | string | null; unit: string; currency: string;
  status: 'calculated' | 'unavailable'; reason: string | null; formula: string;
}
function row(metric: string, facts: Fact[], value: number | string | null, unit: string, formula: string, reason: string | null = null, entity?: string): ComputedEvidence {
  if (typeof value === 'number' && !Number.isFinite(value)) { value = null; reason = 'nonfinite-result'; }
  return { id: `calc-${hashValue({ metric, facts: facts.map(f => f.id), formula }).slice(0, 16)}`, metric, entity: entity ?? facts[0]?.entity ?? 'unavailable', period: facts[0]?.period ?? 'unavailable',
    factIds: facts.map(f => f.id), value, unit, currency: unit === 'ratio' || unit === 'count' ? 'XXX' : facts[0]?.currency ?? 'XXX',
    status: value === null ? 'unavailable' : 'calculated', reason: value === null ? reason ?? 'missing-inputs' : null, formula };
}
function compatible(a: Fact, b: Fact, samePeriod = true): boolean {
  return a.entity === b.entity && a.unit === b.unit && a.currency === b.currency && a.basis === b.basis && (!samePeriod || a.period === b.period);
}
function pair(metric: string, left: Fact[], right: Fact[], operation: 'ratio' | 'difference', samePeriod = true): ComputedEvidence {
  const facts = [...left, ...right];
  const formula = operation === 'ratio' ? 'left / right' : 'left - right';
  const unit = operation === 'ratio' ? 'ratio' : left[0]?.unit ?? 'unavailable';
  if (!left.length || !right.length) return row(metric, facts, null, unit, formula);
  if (left.length !== 1 || right.length !== 1) return row(metric, facts, null, unit, formula, 'ambiguous-inputs');
  const [a, b] = [left[0], right[0]];
  if (!compatible(a, b, samePeriod)) return row(metric, facts, null, unit, formula, 'incomparable-entity-period-unit-currency-basis');
  if (typeof a.value !== 'number' || typeof b.value !== 'number') return row(metric, facts, null, unit, formula, 'nonnumeric-inputs');
  if (metric === 'cash_conversion' && b.value <= 0) return row(metric, facts, null, unit, formula, 'nonpositive-net-income-cash-conversion-not-meaningful');
  if (operation === 'ratio' && b.value === 0) return row(metric, facts, null, unit, formula, 'zero-denominator');
  return row(metric, facts, operation === 'ratio' ? a.value / b.value : a.value - b.value, unit, formula);
}
function company(facts: Fact[]): ComputedEvidence[] {
  const result: ComputedEvidence[] = [];
  const groups = new Map<string, Fact[]>();
  for (const fact of facts.filter(f => f.role === 'actual')) {
    const key = JSON.stringify([fact.entity, fact.period]);
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  for (const group of groups.values()) {
    const find = (metric: string) => group.filter(f => f.metric === metric);
    for (const [name, left, right] of [['operating_margin', 'operating_income', 'revenue'], ['net_margin', 'net_income', 'revenue'], ['cash_conversion', 'operating_cash_flow', 'net_income']]) {
      result.push(pair(name, find(left), find(right), 'ratio'));
    }
  }
  return result;
}
function sourceDates(facts: Fact[], packet: RetainedPacket): string[] {
  return facts.flatMap(f => f.evidence.map(e => packet.documents.find(d => d.id === e.sourceId)?.date ?? '')).filter(Boolean).sort();
}
function bridges(facts: Fact[], macro: boolean, packet?: RetainedPacket): ComputedEvidence[] {
  const result: ComputedEvidence[] = [];
  const actuals = facts.filter(f => f.role === 'actual');
  const groups = new Map<string, Fact[]>();
  for (const fact of actuals) {
    const key = JSON.stringify([fact.entity, fact.metric, fact.period]);
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  for (const group of groups.values()) {
    const actual = group[0];
    for (const role of ['consensus', 'prior'] as const) {
      const samePeriod = macro || role === 'consensus';
      const comparisonPeriod = samePeriod ? actual.period : actual.comparisonPeriod;
      const candidates = facts.filter(f => f.entity === actual.entity && f.metric === actual.metric && f.role === role && f.period === comparisonPeriod);
      const name = macro && role === 'prior' ? 'vintage_revision' : `${role}_delta`;
      const comparison = comparisonPeriod === undefined ? row(`${actual.metric}:${name}`, group, null, actual.unit, 'left - explicitly declared prior period', 'comparison-period-not-declared') : pair(`${actual.metric}:${name}`, group, candidates, 'difference', samePeriod);
      if (packet && comparison.status === 'calculated' && (role === 'consensus' || macro)) {
        const currentDates = sourceDates(group, packet), comparisonDates = sourceDates(candidates, packet);
        if (!currentDates.length || !comparisonDates.length || comparisonDates.at(-1)! >= currentDates[0]) {
          comparison.value = null; comparison.status = 'unavailable'; comparison.reason = role === 'consensus' ? 'consensus-not-demonstrably-prerelease' : 'vintage-order-not-established';
        }
      }
      result.push(comparison);
    }
  }
  return result;
}
function policy(facts: Fact[], packet?: RetainedPacket): ComputedEvidence[] {
  const clauses = facts.filter(f => f.role === 'policy' && f.metric.startsWith('clause:'));
  const versions = [...new Set(clauses.map(f => f.period))];
  if (versions.length !== 2) return [row('policy_version_comparison', clauses, null, 'clause-diff', 'compare two source versions in supplied order', 'requires-exactly-two-versions')];
  if (packet) {
    const dates = versions.map(version => sourceDates(clauses.filter(f => f.period === version), packet));
    if (dates.some(d => d.length === 0) || !(dates[0].at(-1)! < dates[1][0] || dates[1].at(-1)! < dates[0][0])) return [row('policy_version_comparison', clauses, null, 'clause-diff', 'compare source publication order', 'version-order-not-established')];
    if (dates[0][0] > dates[1][0]) versions.reverse();
  }
  const output: ComputedEvidence[] = [];
  for (const entity of [...new Set(clauses.map(f => f.entity))]) {
    for (const metric of [...new Set(clauses.filter(f => f.entity === entity).map(f => f.metric))]) {
      const old = clauses.filter(f => f.entity === entity && f.metric === metric && f.period === versions[0]);
      const current = clauses.filter(f => f.entity === entity && f.metric === metric && f.period === versions[1]);
      const evidence = [...old, ...current];
      if (old.length > 1 || current.length > 1) output.push(row(metric, evidence, null, 'clause-diff', 'text equality within supplied excerpts', 'ambiguous-inputs'));
      else output.push(row(metric, evidence, !old.length ? 'added' : !current.length ? 'removed' : old[0].value === current[0].value ? 'unchanged' : 'changed', 'clause-diff', 'text equality within supplied excerpts; not proof of complete-document repeal'));
    }
  }
  return output;
}
function comparisons(facts: Fact[]): ComputedEvidence[] {
  const numeric = facts.filter(f => (f.role === 'actual' || f.role === 'exposure') && typeof f.value === 'number');
  const groups = new Map<string, Fact[]>();
  for (const fact of numeric) {
    const key = JSON.stringify([fact.metric, fact.period, fact.unit, fact.currency, fact.basis]);
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  const result: ComputedEvidence[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    if (new Set(group.map(f => f.entity)).size !== group.length) {
      result.push(row(`${group[0].metric}:comparison`, group, null, group[0].unit, 'max - min across comparable entities', 'ambiguous-inputs'));
      continue;
    }
    const values = group.map(f => f.value as number);
    result.push(row(`${group[0].metric}:cross_entity_range`, group, Math.max(...values) - Math.min(...values), group[0].unit, 'max - min across supplied entities; not a market-wide estimate'));
  }
  return result;
}
export function computeResearchAnalytics(skillId: ResearchSkillId, facts: Fact[], packet?: RetainedPacket): ComputedEvidence[] {
  const kind = RESEARCH_METHODS[skillId].analytics;
  let rows: ComputedEvidence[];
  if (kind === 'company') rows = company(facts);
  else if (kind === 'earnings') rows = [...bridges(facts, false, packet), ...company(facts)];
  else if (kind === 'macro') rows = bridges(facts, true, packet);
  else if (kind === 'policy') rows = policy(facts, packet);
  else if (kind === 'event') rows = facts.filter(f => f.role === 'event').sort((a, b) => a.period < b.period ? -1 : a.period > b.period ? 1 : a.id < b.id ? -1 : 1).map(f => row(`chronology:${f.metric}`, [f], f.value, f.unit, 'sort dated supplied event facts; causality not established'));
  else if (kind === 'industry') rows = comparisons(facts);
  else rows = [...comparisons(facts), ...[...new Set(facts.map(f => f.entity))].sort().map(entity => {
    const evidence = facts.filter(f => f.entity === entity && (f.role === 'actual' || f.role === 'exposure'));
    return row('research_coverage_score', evidence, new Set(evidence.flatMap(f => f.evidence.map(e => e.sourceId))).size, 'count', 'distinct documents supporting actual/exposure facts; lower means verification priority, never allocation', null, entity);
  })];
  if (!rows.length) rows.push(row(`${kind}:coverage`, [], null, 'unavailable', 'No supported comparable inputs', 'missing-task-specific-evidence'));
  // Several unavailable metrics can have no premise IDs. Scope each row to its
  // deterministic position so they never collide in the review target namespace.
  return rows.map((value, index) => ({ ...value, id: `calc-${hashValue({ skillId, index, metric: value.metric, factIds: value.factIds }).slice(0, 16)}` }));
}
