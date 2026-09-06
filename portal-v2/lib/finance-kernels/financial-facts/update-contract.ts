/**
 * Deterministic contracts for incremental research updates.
 *
 * These pure functions compare only caller-supplied, source-backed facts. They
 * do not persist a thesis, modify a monitor, infer causality, or issue trades.
 */

export class ResearchUpdateContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResearchUpdateContractError';
  }
}

export interface SourcedObservation {
  value: number | string;
  unit: string;
  period: string;
  /** Accounting or measurement basis, for example reported-quarter. */
  basis: string;
  as_of: string;
  source_document_ids: string[];
}

function requireText(value: string, field: string): void {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ResearchUpdateContractError(`${field} is required`);
  }
}

function requireTimestamp(value: string, field: string): void {
  requireText(value, field);
  if (!Number.isFinite(Date.parse(value))) {
    throw new ResearchUpdateContractError(`${field} must be a valid timestamp`);
  }
}

function requireSourceIds(sourceIds: string[], field: string): void {
  if (!Array.isArray(sourceIds) || sourceIds.length === 0 || sourceIds.some((id) => typeof id !== 'string' || id.trim() === '')) {
    throw new ResearchUpdateContractError(`${field}.source_document_ids requires at least one source id`);
  }
}

function validateObservation(observation: SourcedObservation, field: string): void {
  if (!observation || (typeof observation.value !== 'number' && typeof observation.value !== 'string')) {
    throw new ResearchUpdateContractError(`${field}.value must be a number or string`);
  }
  if (typeof observation.value === 'number' && !Number.isFinite(observation.value)) {
    throw new ResearchUpdateContractError(`${field}.value must be finite`);
  }
  if (typeof observation.value === 'string' && observation.value.trim() === '') {
    throw new ResearchUpdateContractError(`${field}.value must not be empty`);
  }
  requireText(observation.unit, `${field}.unit`);
  requireText(observation.period, `${field}.period`);
  requireText(observation.basis, `${field}.basis`);
  requireTimestamp(observation.as_of, `${field}.as_of`);
  requireSourceIds(observation.source_document_ids, field);
}

export type ComparisonStatus = 'compared' | 'missing-benchmark' | 'incomparable';

export interface ObservationComparison {
  status: ComparisonStatus;
  actual: SourcedObservation;
  benchmark: SourcedObservation | null;
  absolute_delta: number | null;
  pct_delta: number | null;
  reason: 'unit-or-basis-mismatch' | 'period-mismatch' | 'non-numeric' | null;
}

export interface EarningsMetricInput {
  key: string;
  label: string;
  actual: SourcedObservation;
  estimate?: SourcedObservation;
  prior?: SourcedObservation;
  favorable_direction?: 'higher' | 'lower';
}

export interface SourcedNote {
  text: string;
  source_document_ids: string[];
}

export interface EarningsMetricBridge {
  key: string;
  label: string;
  actual_vs_estimate: ObservationComparison;
  actual_vs_prior: ObservationComparison;
  surprise: 'beat' | 'miss' | 'inline' | null;
}

function compareObservations(
  actual: SourcedObservation,
  benchmark: SourcedObservation | undefined,
  requireSamePeriod: boolean,
): ObservationComparison {
  if (!benchmark) {
    return {
      status: 'missing-benchmark',
      actual,
      benchmark: null,
      absolute_delta: null,
      pct_delta: null,
      reason: null,
    };
  }
  if (actual.unit !== benchmark.unit || actual.basis !== benchmark.basis) {
    return {
      status: 'incomparable', actual, benchmark,
      absolute_delta: null, pct_delta: null, reason: 'unit-or-basis-mismatch',
    };
  }
  if (requireSamePeriod && actual.period !== benchmark.period) {
    return {
      status: 'incomparable', actual, benchmark,
      absolute_delta: null, pct_delta: null, reason: 'period-mismatch',
    };
  }
  if (typeof actual.value !== 'number' || typeof benchmark.value !== 'number') {
    return {
      status: 'incomparable', actual, benchmark,
      absolute_delta: null, pct_delta: null, reason: 'non-numeric',
    };
  }
  const absolute = actual.value - benchmark.value;
  return {
    status: 'compared',
    actual,
    benchmark,
    absolute_delta: absolute,
    pct_delta: benchmark.value === 0 ? null : absolute / Math.abs(benchmark.value),
    reason: null,
  };
}

function classifySurprise(
  comparison: ObservationComparison,
  favorableDirection: EarningsMetricInput['favorable_direction'],
): EarningsMetricBridge['surprise'] {
  if (comparison.status !== 'compared' || comparison.absolute_delta === null || !favorableDirection) return null;
  if (comparison.absolute_delta === 0) return 'inline';
  const favorable = favorableDirection === 'higher'
    ? comparison.absolute_delta > 0
    : comparison.absolute_delta < 0;
  return favorable ? 'beat' : 'miss';
}

export function buildEarningsCommentaryBridge(input: {
  reporting_period: string;
  metrics: EarningsMetricInput[];
  one_time_items?: SourcedNote[];
}): {
  reporting_period: string;
  metrics: EarningsMetricBridge[];
  one_time_items: SourcedNote[];
  thesis_action: 'human-review-required';
} {
  requireText(input.reporting_period, 'reporting_period');
  if (!Array.isArray(input.metrics)) throw new ResearchUpdateContractError('metrics must be an array');
  const keys = new Set<string>();
  const metrics = input.metrics.map((metric, index): EarningsMetricBridge => {
    requireText(metric.key, `metrics[${index}].key`);
    requireText(metric.label, `metrics[${index}].label`);
    if (keys.has(metric.key)) throw new ResearchUpdateContractError(`metrics contains duplicate key: ${metric.key}`);
    keys.add(metric.key);
    validateObservation(metric.actual, `metrics[${index}].actual`);
    if (metric.actual.period !== input.reporting_period) {
      throw new ResearchUpdateContractError(`metrics[${index}].actual.period must match reporting_period`);
    }
    if (metric.estimate) validateObservation(metric.estimate, `metrics[${index}].estimate`);
    if (metric.prior) validateObservation(metric.prior, `metrics[${index}].prior`);
    const actualVsEstimate = compareObservations(metric.actual, metric.estimate, true);
    return {
      key: metric.key,
      label: metric.label,
      actual_vs_estimate: actualVsEstimate,
      actual_vs_prior: compareObservations(metric.actual, metric.prior, false),
      surprise: classifySurprise(actualVsEstimate, metric.favorable_direction),
    };
  });

  const oneTimeItems = input.one_time_items ?? [];
  for (const [index, item] of oneTimeItems.entries()) {
    requireText(item.text, `one_time_items[${index}].text`);
    requireSourceIds(item.source_document_ids, `one_time_items[${index}]`);
  }

  return {
    reporting_period: input.reporting_period,
    metrics,
    one_time_items: oneTimeItems,
    thesis_action: 'human-review-required',
  };
}

