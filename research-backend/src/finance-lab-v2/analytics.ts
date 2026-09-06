import { hashValue, type Fact, type RetainedPacket } from './evidence';
import { RESEARCH_METHODS, type ResearchSkillId } from './methods';

export interface ComputedEvidence {
  id: string; metric: string; entity: string; period: string; factIds: string[];
  value: number | string | null; unit: string; currency: string;
  status: 'calculated' | 'unavailable'; reason: string | null; formula: string;
}
function row(metric: string, facts: Fact[], value: number | string | null, unit: string, formula: string, reason: string | null = null, entity?: string, period?: string): ComputedEvidence {
  if (typeof value === 'number' && !Number.isFinite(value)) { value = null; reason = 'nonfinite-result'; }
  const identity = !facts.length && entity && period ? { entity, period } : {};
  return { id: `calc-${hashValue({ metric, facts: facts.map(f => f.id), formula, ...identity }).slice(0, 16)}`, metric, entity: entity ?? facts[0]?.entity ?? 'unavailable', period: period ?? facts[0]?.period ?? 'unavailable',
    factIds: [...new Set(facts.map(f => f.id))], value, unit, currency: ['ratio', 'count', 'percentage-points', 'score-1-5-higher-better'].includes(unit) ? 'XXX' : facts[0]?.currency ?? 'XXX',
    status: value === null ? 'unavailable' : 'calculated', reason: value === null ? reason ?? 'missing-inputs' : null, formula };
}
function compatible(a: Fact, b: Fact, samePeriod = true): boolean {
  return a.entity === b.entity && a.unit === b.unit && a.currency === b.currency && a.basis === b.basis && (!samePeriod || a.period === b.period);
}
function pair(metric: string, left: Fact[], right: Fact[], operation: 'ratio' | 'difference', samePeriod = true, context?: Pick<Fact,'entity'|'period'>): ComputedEvidence {
  const facts = [...left, ...right];
  const formula = operation === 'ratio' ? 'left / right' : 'left - right';
  const unit = operation === 'ratio' ? 'ratio' : left[0]?.unit ?? 'unavailable';
  if (!left.length || !right.length) return row(metric, facts, null, unit, formula, null, context?.entity, context?.period);
  if (left.length !== 1 || right.length !== 1) return row(metric, facts, null, unit, formula, 'ambiguous-inputs');
  const [a, b] = [left[0], right[0]];
  if (!compatible(a, b, samePeriod)) return row(metric, facts, null, unit, formula, 'incomparable-entity-period-unit-currency-basis');
  if (typeof a.value !== 'number' || typeof b.value !== 'number') return row(metric, facts, null, unit, formula, 'nonnumeric-inputs');
  if (metric === 'cash_conversion' && b.value <= 0) return row(metric, facts, null, unit, formula, 'nonpositive-net-income-cash-conversion-not-meaningful');
  if (operation === 'ratio' && b.value === 0) return row(metric, facts, null, unit, formula, 'zero-denominator');
  return row(metric, facts, operation === 'ratio' ? a.value / b.value : a.value - b.value, unit, formula);
}
function grouped(facts: Fact[], keys: Array<keyof Fact> = ['entity', 'period']): Fact[][] {
  const groups = new Map<string, Fact[]>();
  for (const fact of facts) {
    const key = JSON.stringify(keys.map(k => fact[k]));
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  return [...groups.values()];
}
/** Internal fixed recipes only. No model-authored expression is evaluated. */
function recipe(metric: string, inputs: Fact[][], unit: string, formula: string, check: (facts: Fact[]) => string | null, calculate: (values: number[]) => number): ComputedEvidence {
  const facts = inputs.flat();
  if (inputs.some(a => a.length !== 1)) return row(metric, facts, null, unit, formula, inputs.some(a => a.length > 1) ? 'ambiguous-inputs' : 'missing-inputs');
  if (facts.some(f => typeof f.value !== 'number')) return row(metric, facts, null, unit, formula, 'nonnumeric-inputs');
  const error = check(facts);
  return row(metric, facts, error ? null : calculate(facts.map(f => f.value as number)), unit, formula, error);
}
const same = (facts: Fact[]) => facts.every(f => compatible(facts[0], f)) ? null : 'incomparable-entity-period-unit-currency-basis';
function growth(facts: Fact[], forecast = false): ComputedEvidence[] {
  const result: ComputedEvidence[] = [];
  for (const current of grouped(facts.filter(f => f.role === (forecast ? 'forecast' : 'actual') && (forecast ? f.metric==='revenue' : ['revenue','operating_income','receivables','eps'].includes(f.metric))), ['entity','metric','period'])) {
    current.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    const a = current[0];
    const metric = forecast ? 'forecast_growth' : a.metric === 'eps' ? 'eps:prior_growth' : `${a.metric}_growth`;
    if (current.length !== 1) { result.push(row(metric,current,null,'ratio','(current - explicitly declared previous) / previous','ambiguous-inputs')); continue; }
    if (!a.comparisonPeriod) { result.push(row(metric, current, null, 'ratio', '(current - explicitly declared previous) / previous', 'comparison-period-not-declared')); continue; }
    const previous = facts.filter(f => f.entity === a.entity && f.metric === a.metric && f.period === a.comparisonPeriod && f.role === (forecast ? 'actual' : 'prior'));
    result.push(recipe(metric, [current, previous], 'ratio', '(current - explicitly declared previous) / previous', ([x,y]) => !compatible(x,y,false) ? 'incomparable-entity-unit-currency-basis' : (y.value as number) <= 0 ? 'nonpositive-growth-base' : null, ([x,y]) => (x-y)/y));
  }
  return result;
}
function company(facts: Fact[], packet?: RetainedPacket): ComputedEvidence[] {
  const result: ComputedEvidence[] = [];
  for (const group of grouped(facts.filter(f => f.role === 'actual' || f.role === 'prior'), ['entity','period','role'])) {
    const find = (metric: string) => group.filter(f => f.metric === metric);
    for (const [name, left, right] of [['operating_margin', 'operating_income', 'revenue'], ['net_margin', 'net_income', 'revenue'], ['gross_margin','gross_profit','revenue'], ['cash_conversion', 'operating_cash_flow', 'net_income']]) {
      result.push(pair(name, find(left), find(right), 'ratio', true, group[0]));
    }
    for (const [prefix, profit, adjustment] of [['operating','operating_income','operating_nonrecurring_gain'],['gross','gross_profit','gross_nonrecurring_credit']]) {
      if (!find(adjustment).length) continue;
      if (prefix === 'operating') result.push(pair('underlying_operating_income', find(profit), find(adjustment), 'difference'));
      result.push(recipe(`underlying_${prefix}_margin`, [find(profit),find(adjustment),find('revenue')], 'ratio', '(reported profit - disclosed nonrecurring credit) / revenue; not a complete normalization', fs => same(fs) ?? ((fs[2].value as number) <= 0 ? 'nonpositive-revenue' : null), ([p,a,r]) => (p-a)/r));
    }
    if (find('overdue_fraction').length) result.push(recipe('overdue',[find('receivables'),find('overdue_fraction')],find('receivables')[0]?.unit ?? 'unavailable','receivables * disclosed overdue fraction',([a,b]) => a.entity !== b.entity || a.period !== b.period || a.basis !== b.basis || b.unit !== 'ratio' || b.currency !== 'XXX' ? 'incomparable-aging-basis' : (b.value as number)<0 || (b.value as number)>1 || (a.value as number)<0 ? 'invalid-aging-inputs' : null,([a,b])=>a*b));
    if (find('overdue_receivables').length || find('subsequent_collections').length) result.push(recipe('remaining_overdue',[find('overdue_receivables'),find('subsequent_collections')],find('overdue_receivables')[0]?.unit ?? 'unavailable','overdue receivables - subsequent collections of the same identified balance',fs=>same(fs) ?? ((fs[0].value as number)<0 || (fs[1].value as number)<0 || (fs[1].value as number)>(fs[0].value as number) ? 'invalid-collection-balance' : null),([a,b])=>a-b));
    if (group[0].role === 'actual' && find('gross_profit').length) {
      const consensus = facts.filter(f=>f.entity===group[0].entity && f.period===group[0].period && f.metric==='gross_margin' && f.role==='consensus');
      result.push(recipe('gross_margin:consensus_delta_pp',[find('gross_profit'),find('revenue'),consensus],'percentage-points','100 * (gross profit / revenue - prerelease consensus margin)',([a,b,c])=>!compatible(a,b) || c.basis!==a.basis || !['ratio','percent'].includes(c.unit) || c.currency!=='XXX' ? 'incomparable-margin-basis' : (b.value as number)<=0 ? 'nonpositive-revenue' : packet && !precedes([c],[a,b],packet) ? 'consensus-not-demonstrably-prerelease' : null,([p,r,c])=>100*(p/r-c/(consensus[0]?.unit==='percent'?100:1))));
    }
  }
  return [...result,...growth(facts),...growth(facts,true)];
}
function precedes(before: Fact[], after: Fact[], packet: RetainedPacket): boolean {
  const oldDates=sourceDates(before,packet), newDates=sourceDates(after,packet);
  return !!oldDates.length && !!newDates.length && oldDates.at(-1)! < newDates[0];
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
function supplyAndExposure(facts: Fact[], skillId: ResearchSkillId): ComputedEvidence[] {
  const output: ComputedEvidence[] = [];
  for (const group of grouped(facts.filter(f=>f.role==='actual'||f.role==='exposure'))) {
    const find=(metric:string)=>group.filter(f=>f.metric===metric);
    if (skillId==='research.thematic-report' && find('segment_revenue').length) output.push(recipe('segment_exposure',[find('segment_revenue'),find('revenue')],'ratio','same-basis theme segment revenue / total revenue',fs=>same(fs) ?? ((fs[0].value as number)<0||(fs[1].value as number)<=0||(fs[0].value as number)>(fs[1].value as number)?'invalid-segment-total-boundary':null),([a,b])=>a/b));
    if (find('feedstock').length || find('licensed_processing_capacity').length) {
      for (const [metric,sign] of [['processing_gap',1],['capacity_surplus',-1]] as const) output.push(recipe(metric,[find('feedstock'),find('licensed_processing_capacity')],group[0].unit,'max(0, signed (feedstock - licensed capacity)); identical throughput basis required',fs=>same(fs) ?? (fs.some(f=>(f.value as number)<0)?'negative-capacity-or-demand':null),([a,b])=>Math.max(0,sign*(a-b))));
    }
    if (find('qualified_capacity').length || (find('demand').length && !group.some(f=>f.metric.includes('_capacity:')))) {
      const check=(fs:Fact[])=>same(fs) ?? (fs.some(f=>(f.value as number)<0)?'negative-capacity-demand-or-inventory':null);
      for (const [metric,sign] of [['near_term_gap',1],['potential_excess',-1],['qualified_gap',1]] as const) output.push(recipe(metric,[find('demand'),find('qualified_capacity'),find('usable_inventory')],find('demand')[0]?.unit??'unavailable','max(0, signed (demand - qualified capacity - explicitly usable inventory))',check,([d,c,i])=>Math.max(0,sign*(d-c-i))));
      if (find('qualified_capacity_addition').length) output.push(recipe('qualified_surplus',[find('demand'),find('qualified_capacity'),find('usable_inventory'),find('qualified_capacity_addition')],find('demand')[0]?.unit??'unavailable','max(0, qualified capacity + explicit qualified addition + usable inventory - demand)',check,([d,c,i,a])=>Math.max(0,c+a+i-d)));
    }
  }
  return output;
}
function chain(facts: Fact[]): ComputedEvidence[] {
  const output: ComputedEvidence[]=[];
  for (const group of grouped(facts.filter(f=>f.role==='actual'||f.role==='exposure'))) {
    const capacities=group.filter(f=>/^(serial_capacity|installed_capacity|parallel_capacity|qualified_yield):/.test(f.metric));
    if (!capacities.length) continue;
    const stages=[...new Set(capacities.map(f=>f.metric.split(':').slice(1).join(':')))];
    const completed: ComputedEvidence[]=[];
    for (const stage of stages) {
      const get=(prefix:string)=>group.filter(f=>f.metric===`${prefix}:${stage}`);
      const direct=get('serial_capacity'), installed=get('installed_capacity'), yieldFacts=get('qualified_yield'), parallel=get('parallel_capacity');
      const premises=[...direct,...installed,...yieldFacts,...parallel];
      const anchor=direct[0]??installed[0]??parallel[0];
      let reason:string|null=null, capacity:number|null=null;
      if (!anchor || stages.length<2 || !anchor.basis.startsWith('one-to-one-serial:') || capacities.some(f=>f.basis!==anchor.basis)) reason='explicit-one-to-one-serial-system-required';
      else if (direct.length>1||installed.length>1||yieldFacts.length>1||parallel.length>1||(direct.length>0&&(installed.length>0||yieldFacts.length>0))) reason='ambiguous-stage-capacity';
      else if (!direct.length && (!installed.length||!yieldFacts.length)) reason='missing-stage-capacity-or-yield';
      else if (premises.some(f=>typeof f.value!=='number'||(f.value as number)<0) || premises.filter(f=>!f.metric.startsWith('qualified_yield:')).some(f=>!compatible(anchor,f))) reason='incomparable-or-negative-stage-capacity';
      else if (yieldFacts.length && (yieldFacts[0].unit!=='ratio'||yieldFacts[0].currency!=='XXX'||(yieldFacts[0].value as number)>1)) reason='invalid-qualified-yield';
      else capacity=(direct.length ? direct[0].value as number : (installed[0].value as number)*(yieldFacts[0].value as number))+(parallel[0]?.value as number ?? 0);
      const computed=row(yieldFacts.length?'effective_capacity':'qualified_stage_capacity',premises,capacity,anchor?.unit??'unavailable',`qualified serial stage ${stage}: direct capacity OR installed * disclosed yield, plus explicitly qualified parallel capacity`,reason);
      completed.push(computed);output.push(computed);
    }
    const physical=capacities.filter(f=>!f.metric.startsWith('qualified_yield:'));
    const throughput=completed.every(c=>c.status==='calculated') && physical.every(f=>compatible(physical[0],f)) ? Math.min(...completed.map(c=>c.value as number)) : null;
    output.push(row('throughput',capacities,throughput,physical[0]?.unit??'unavailable','min(effective capacity across all explicitly supplied one-to-one serial stages); not proof of omitted-stage completeness','unavailable-or-incomparable-stage'));
    const demand=group.filter(f=>f.metric==='demand');
    const valid=throughput!==null&&demand.length===1&&physical[0]&&compatible(physical[0],demand[0])&&typeof demand[0].value==='number'&&demand[0].value>=0;
    output.push(row('gap',[...capacities,...demand],valid?Math.max(0,(demand[0].value as number)-throughput!):null,physical[0]?.unit??'unavailable','max(0, demand - system throughput)','unavailable-throughput-or-incomparable-demand'));
  }
  return output;
}
function eventScale(facts: Fact[]): ComputedEvidence[] {
  return grouped(facts.filter(f=>f.role==='actual'&&f.metric==='firm_order_value')).map(current=>{
    const order=current[0], revenue=facts.filter(f=>f.entity===order.entity&&f.role==='prior'&&f.metric==='revenue'&&f.period===order.comparisonPeriod);
    return recipe('order_vs_prior_revenue',[current,revenue],'ratio','firm order value / explicitly named prior annual revenue; order is not recognized sales',([a,b])=>!a.comparisonPeriod?'comparison-period-not-declared':!compatible(a,b,false)?'incomparable-order-and-revenue':(b.value as number)<=0||(a.value as number)<0?'invalid-order-scale-inputs':null,([a,b])=>a/b);
  });
}
function macroChanges(facts: Fact[]): ComputedEvidence[] {
  const output:ComputedEvidence[]=[];
  for(const current of grouped(facts.filter(f=>f.role==='actual'&&f.comparisonPeriod!==undefined),['entity','metric','period'])) {
    const a=current[0], prior=facts.filter(f=>f.role==='prior'&&f.entity===a.entity&&f.metric===a.metric&&f.period===a.comparisonPeriod);
    output.push(recipe(`${a.metric}:prior_delta`,[current,prior],['percent','ratio'].includes(a.unit)?'percentage-points':a.unit,'current - explicitly declared prior observation; ratios converted to percentage points',([x,y])=>compatible(x,y,false)?null:'incomparable-frequency-period-unit-currency-basis',([x,y])=>(x-y)*(a.unit==='ratio'?100:1)));
  }
  for(const weights of grouped(facts.filter(f=>f.metric.startsWith('scenario_weight:')))) {
    const valid=weights.every(f=>f.unit==='ratio'&&f.currency==='XXX'&&f.basis===weights[0].basis&&typeof f.value==='number'&&f.value>=0&&f.value<=1)&&new Set(weights.map(f=>f.metric)).size===weights.length;
    output.push(row('scenario_weight_total',weights,valid?weights.reduce((n,f)=>n+(f.value as number),0):null,'ratio','sum of explicitly supplied scenario weights; neither scenario completeness nor probabilities validated','invalid-or-ambiguous-scenario-weights'));
  }
  return output;
}
function policyThresholds(facts: Fact[], packet?:RetainedPacket):ComputedEvidence[] {
  const output:ComputedEvidence[]=[];
  const thresholds=facts.filter(f=>f.role==='policy'&&f.metric.startsWith('policy_threshold:'));
  for(const group of grouped(thresholds,['entity','metric','basis','unit','currency'])) {
    const versions=[...new Set(group.map(f=>f.period))];
    if(packet) versions.sort((a,b)=>(sourceDates(group.filter(f=>f.period===a),packet)[0]??'').localeCompare(sourceDates(group.filter(f=>f.period===b),packet)[0]??''));
    const before=group.filter(f=>f.period===versions[0]),current=group.filter(f=>f.period===versions[1]);
    const ordered=versions.length===2 && (!packet||precedes(before,current,packet));
    output.push(recipe('threshold_change',[current,before],group[0].unit,'new threshold - earlier threshold within same authority, clause, basis and unit',fs=>!ordered?'version-order-not-established':compatible(fs[0],fs[1],false)?null:'incomparable-thresholds',([a,b])=>a-b));
    for(const operators of grouped(facts.filter(f=>f.metric==='policy_capacity'&&f.comparisonPeriod===versions[1]&&(f.role==='actual'||f.role==='exposure')))) {
      // Exactly one matching threshold across ALL authorities is required. A source
      // must establish legal applicability separately; this is measurement only.
      const op=operators[0], matches=thresholds.filter(f=>f.period===op.comparisonPeriod&&f.basis===op.basis&&f.unit===op.unit&&f.currency===op.currency);
      output.push(recipe('above_new_threshold',[operators,matches],op.unit,'operator capacity - referenced new threshold; not an applicability or compliance determination',()=>ordered?null:'version-order-not-established',([a,b])=>a-b));
    }
  }
  return output;
}
function weightedStrategy(facts:Fact[]):ComputedEvidence[] {
  const output:ComputedEvidence[]=[];
  for(const scores of grouped(facts.filter(f=>['demand_score','valuation_score','liquidity_eligible'].includes(f.metric)))) {
    const first=scores[0], get=(metric:string)=>scores.filter(f=>f.metric===metric);
    const weights=(metric:string)=>facts.filter(f=>f.metric===metric&&f.period===first.period&&f.basis===first.basis);
    output.push(recipe('weighted_research_score',[get('demand_score'),get('valuation_score'),weights('demand_weight'),weights('valuation_weight'),get('liquidity_eligible')],'score-1-5-higher-better','demand score * user demand weight + valuation score * user valuation weight, subject to supplied eligibility; research ordering only, never allocation',([d,v,dw,vw,l])=>{
      if([d,v,dw,vw,l].some(f=>f.basis!==first.basis||f.period!==first.period||f.currency!=='XXX'))return 'incomparable-rubric';
      if([d,v].some(f=>f.unit!=='score-1-5-higher-better'||(f.value as number)<1||(f.value as number)>5))return 'invalid-ordinal-score';
      if([dw,vw].some(f=>f.unit!=='ratio'||(f.value as number)<0||(f.value as number)>1)||Math.abs((dw.value as number)+(vw.value as number)-1)>1e-12)return 'invalid-explicit-weights';
      return l.unit!=='boolean'||l.value!==1?'liquidity-eligibility-not-established':null;
    },([d,v,dw,vw])=>d*dw+v*vw));
  }
  return output;
}
export function computeResearchAnalytics(skillId: ResearchSkillId, facts: Fact[], packet?: RetainedPacket): ComputedEvidence[] {
  const kind = RESEARCH_METHODS[skillId].analytics;
  let rows: ComputedEvidence[];
  if (kind === 'company') rows = company(facts,packet);
  else if (kind === 'earnings') rows = [...bridges(facts, false, packet), ...company(facts,packet)];
  else if (kind === 'macro') rows = [...bridges(facts, true, packet),...macroChanges(facts)];
  else if (kind === 'policy') rows = [...policy(facts, packet),...policyThresholds(facts,packet)];
  else if (kind === 'event') rows = [...eventScale(facts),...(skillId==='research.industry-commentary'?supplyAndExposure(facts,skillId):[]),...facts.filter(f => f.role === 'event').sort((a, b) => a.period < b.period ? -1 : a.period > b.period ? 1 : a.id < b.id ? -1 : 1).map(f => row(`chronology:${f.metric}`, [f], f.value, f.unit, 'sort dated supplied event facts; causality not established'))];
  else if (kind === 'industry') rows = [...comparisons(facts),...supplyAndExposure(facts,skillId),...(skillId==='research.value-chain-report'?chain(facts):[])];
  else rows = [...weightedStrategy(facts),...comparisons(facts), ...[...new Set(facts.map(f => f.entity))].sort().map(entity => {
    const evidence = facts.filter(f => f.entity === entity && (f.role === 'actual' || f.role === 'exposure'));
    return row('research_coverage_score', evidence, new Set(evidence.flatMap(f => f.evidence.map(e => e.sourceId))).size, 'count', 'distinct documents supporting actual/exposure facts; lower means verification priority, never allocation', null, entity);
  })];
  if (!rows.length) rows.push(row(`${kind}:coverage`, [], null, 'unavailable', 'No supported comparable inputs', 'missing-task-specific-evidence'));
  // Several unavailable metrics can have no premise IDs. Scope each row to its
  // deterministic position so they never collide in the review target namespace.
  return rows.map((value, index) => ({ ...value, id: `calc-${hashValue({ skillId, index, metric: value.metric, factIds: value.factIds }).slice(0, 16)}` }));
}
