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

export interface ResearchMetricSnapshot {
  key: string;
  label: string;
  observation: SourcedObservation;
}

export interface VersionedResearchSnapshot {
  version_id: string;
  as_of: string;
  metrics: ResearchMetricSnapshot[];
}

export type CompanyMetricDeltaStatus =
  | 'added'
  | 'removed'
  | 'changed'
  | 'incomparable';

export interface CompanyMetricDelta {
  key: string;
  label: string;
  status: CompanyMetricDeltaStatus;
  previous: SourcedObservation | null;
  current: SourcedObservation | null;
  absolute_delta: number | null;
  pct_delta: number | null;
  reason: 'unit-or-basis-mismatch' | null;
}

export interface CompanyUpdateDelta {
  lineage: {
    previous_version_id: string;
    current_version_id: string;
  };
  previous_as_of: string;
  current_as_of: string;
  changes: CompanyMetricDelta[];
  unchanged_count: number;
  thesis_action: 'human-review-required';
  monitor_action: 'human-confirmation-required';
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

function validateSnapshot(snapshot: VersionedResearchSnapshot, field: string): Map<string, ResearchMetricSnapshot> {
  requireText(snapshot.version_id, `${field}.version_id`);
  requireTimestamp(snapshot.as_of, `${field}.as_of`);
  if (!Array.isArray(snapshot.metrics)) {
    throw new ResearchUpdateContractError(`${field}.metrics must be an array`);
  }
  const byKey = new Map<string, ResearchMetricSnapshot>();
  for (const [index, metric] of snapshot.metrics.entries()) {
    requireText(metric.key, `${field}.metrics[${index}].key`);
    requireText(metric.label, `${field}.metrics[${index}].label`);
    if (byKey.has(metric.key)) {
      throw new ResearchUpdateContractError(`${field}.metrics contains duplicate key: ${metric.key}`);
    }
    validateObservation(metric.observation, `${field}.metrics[${index}].observation`);
    byKey.set(metric.key, metric);
  }
  return byKey;
}

function numericDelta(
  current: SourcedObservation,
  previous: SourcedObservation,
): Pick<CompanyMetricDelta, 'absolute_delta' | 'pct_delta'> {
  if (typeof current.value !== 'number' || typeof previous.value !== 'number') {
    return { absolute_delta: null, pct_delta: null };
  }
  const absolute = current.value - previous.value;
  return {
    absolute_delta: absolute,
    pct_delta: previous.value === 0 ? null : absolute / Math.abs(previous.value),
  };
}

export function buildCompanyUpdateDelta(input: {
  previous: VersionedResearchSnapshot;
  current: VersionedResearchSnapshot;
}): CompanyUpdateDelta {
  const previousByKey = validateSnapshot(input.previous, 'previous');
  const currentByKey = validateSnapshot(input.current, 'current');
  if (input.previous.version_id === input.current.version_id) {
    throw new ResearchUpdateContractError('previous and current version_id must differ');
  }

  const keys = [...new Set([...previousByKey.keys(), ...currentByKey.keys()])].sort();
  const changes: CompanyMetricDelta[] = [];
  let unchangedCount = 0;

  for (const key of keys) {
    const previous = previousByKey.get(key);
    const current = currentByKey.get(key);
    if (!previous && current) {
      changes.push({
        key,
        label: current.label,
        status: 'added',
        previous: null,
        current: current.observation,
        absolute_delta: null,
        pct_delta: null,
        reason: null,
      });
      continue;
    }
    if (previous && !current) {
      changes.push({
        key,
        label: previous.label,
        status: 'removed',
        previous: previous.observation,
        current: null,
        absolute_delta: null,
        pct_delta: null,
        reason: null,
      });
      continue;
    }

    const before = previous!.observation;
    const after = current!.observation;
    if (before.unit !== after.unit || before.basis !== after.basis) {
      changes.push({
        key,
        label: current!.label,
        status: 'incomparable',
        previous: before,
        current: after,
        absolute_delta: null,
        pct_delta: null,
        reason: 'unit-or-basis-mismatch',
      });
      continue;
    }
    if (before.value === after.value) {
      unchangedCount += 1;
      continue;
    }
    changes.push({
      key,
      label: current!.label,
      status: 'changed',
      previous: before,
      current: after,
      ...numericDelta(after, before),
      reason: null,
    });
  }

  return {
    lineage: {
      previous_version_id: input.previous.version_id,
      current_version_id: input.current.version_id,
    },
    previous_as_of: input.previous.as_of,
    current_as_of: input.current.as_of,
    changes,
    unchanged_count: unchangedCount,
    thesis_action: 'human-review-required',
    monitor_action: 'human-confirmation-required',
  };
}

