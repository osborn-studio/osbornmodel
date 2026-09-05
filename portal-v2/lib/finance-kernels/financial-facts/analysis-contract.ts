/**
 * Deterministic contracts for financial and industry analysis.
 *
 * These functions only organise caller-supplied, source-backed observations.
 * They do not fetch data, persist research state, infer missing values, establish
 * market causality, recommend securities, or place trades.
 */

import {
  buildEarningsCommentaryBridge,
  type EarningsMetricBridge,
  type EarningsMetricInput,
  type SourcedNote,
  type SourcedObservation,
} from './update-contract';

export type { SourcedObservation } from './update-contract';

export class ResearchAnalysisContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResearchAnalysisContractError';
  }
}

function requireText(value: string, field: string): void {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ResearchAnalysisContractError(`${field} is required`);
  }
}

function requireTimestamp(value: string, field: string): void {
  requireText(value, field);
  if (!Number.isFinite(Date.parse(value))) {
    throw new ResearchAnalysisContractError(`${field} must be a valid timestamp`);
  }
}

function requireSourceIds(sourceIds: string[], field: string): void {
  if (!Array.isArray(sourceIds) || sourceIds.length === 0 || sourceIds.some((id) => typeof id !== 'string' || id.trim() === '')) {
    throw new ResearchAnalysisContractError(`${field}.source_document_ids requires at least one source id`);
  }
}

function validateObservation(observation: SourcedObservation, field: string): void {
  if (!observation || (typeof observation.value !== 'number' && typeof observation.value !== 'string')) {
    throw new ResearchAnalysisContractError(`${field}.value must be a number or string`);
  }
  if (typeof observation.value === 'number' && !Number.isFinite(observation.value)) {
    throw new ResearchAnalysisContractError(`${field}.value must be finite`);
  }
  if (typeof observation.value === 'string' && observation.value.trim() === '') {
    throw new ResearchAnalysisContractError(`${field}.value must not be empty`);
  }
  requireText(observation.unit, `${field}.unit`);
  requireText(observation.period, `${field}.period`);
  requireText(observation.basis, `${field}.basis`);
  requireTimestamp(observation.as_of, `${field}.as_of`);
  requireSourceIds(observation.source_document_ids, field);
}

function validateSourcedNotes(notes: SourcedNote[], field: string): void {
  for (const [index, note] of notes.entries()) {
    requireText(note.text, `${field}[${index}].text`);
    requireSourceIds(note.source_document_ids, `${field}[${index}]`);
  }
}

export interface CashConversionInput {
  operating_cash_flow: SourcedObservation;
  net_income: SourcedObservation;
}

export interface CashConversionResult {
  status: 'calculated' | 'unavailable' | 'incomparable';
  ratio: number | null;
  reason: 'missing-inputs' | 'unit-or-basis-mismatch' | 'period-mismatch' | 'zero-net-income' | null;
}

export function buildEarningsInterpretation(input: {
  reporting_period: string;
  metrics: EarningsMetricInput[];
  cash_conversion?: CashConversionInput;
  guidance?: SourcedNote[];
  one_time_items?: SourcedNote[];
}): {
  reporting_period: string;
  metrics: EarningsMetricBridge[];
  accounting_bases: string[];
  cash_conversion: CashConversionResult;
  guidance: SourcedNote[];
  one_time_items: SourcedNote[];
  thesis_action: 'human-review-required';
} {
  const guidance = input.guidance ?? [];
  const oneTimeItems = input.one_time_items ?? [];
  validateSourcedNotes(guidance, 'guidance');
  validateSourcedNotes(oneTimeItems, 'one_time_items');

  // The existing bridge is the canonical comparison implementation and rejects
  // missing sources while degrading mismatched periods/bases to incomparable.
  const bridge = buildEarningsCommentaryBridge({
    reporting_period: input.reporting_period,
    metrics: input.metrics,
    one_time_items: oneTimeItems,
  });

  const accountingBases = new Set<string>();
  for (const metric of input.metrics) {
    accountingBases.add(metric.actual.basis);
    if (metric.estimate) accountingBases.add(metric.estimate.basis);
    if (metric.prior) accountingBases.add(metric.prior.basis);
  }

  let cashConversion: CashConversionResult = {
    status: 'unavailable', ratio: null, reason: 'missing-inputs',
  };
  if (input.cash_conversion) {
    const { operating_cash_flow: cashFlow, net_income: netIncome } = input.cash_conversion;
    validateObservation(cashFlow, 'cash_conversion.operating_cash_flow');
    validateObservation(netIncome, 'cash_conversion.net_income');
    if (cashFlow.period !== input.reporting_period || netIncome.period !== input.reporting_period) {
      cashConversion = { status: 'incomparable', ratio: null, reason: 'period-mismatch' };
    } else if (cashFlow.unit !== netIncome.unit || cashFlow.basis !== netIncome.basis) {
      cashConversion = { status: 'incomparable', ratio: null, reason: 'unit-or-basis-mismatch' };
    } else if (typeof cashFlow.value !== 'number' || typeof netIncome.value !== 'number') {
      cashConversion = { status: 'incomparable', ratio: null, reason: 'unit-or-basis-mismatch' };
    } else if (netIncome.value === 0) {
      cashConversion = { status: 'unavailable', ratio: null, reason: 'zero-net-income' };
    } else {
      cashConversion = { status: 'calculated', ratio: cashFlow.value / netIncome.value, reason: null };
    }
  }

  return {
    reporting_period: input.reporting_period,
    metrics: bridge.metrics,
    accounting_bases: [...accountingBases].sort(),
    cash_conversion: cashConversion,
    guidance,
    one_time_items: bridge.one_time_items,
    thesis_action: 'human-review-required',
  };
}

export type OperatingDriverKind = 'volume' | 'price' | 'mix' | 'other';

export interface OperatingDriver {
  key: string;
  label: string;
  kind: OperatingDriverKind;
  contribution: SourcedObservation;
}

export interface ClassifiedSourcedNote extends SourcedNote {
  classification: 'management-claim' | 'analyst-inference';
}

export function buildOperatingDriverReconciliation(input: {
  reporting_period: string;
  reported_total: SourcedObservation;
  expected_driver_keys: string[];
  drivers: OperatingDriver[];
  tolerance_ratio?: number;
  management_claims?: SourcedNote[];
  analyst_inferences?: SourcedNote[];
}): {
  reporting_period: string;
  reported_total: SourcedObservation;
  drivers: OperatingDriver[];
  reconciliation_status: 'reconciled' | 'unreconciled' | 'unavailable';
  derived_total: number | null;
  absolute_gap: number | null;
  missing_driver_keys: string[];
  management_claims: ClassifiedSourcedNote[];
  analyst_inferences: ClassifiedSourcedNote[];
} {
  requireText(input.reporting_period, 'reporting_period');
  validateObservation(input.reported_total, 'reported_total');
  if (input.reported_total.period !== input.reporting_period) {
    throw new ResearchAnalysisContractError('reported_total.period must match reporting_period');
  }
  if (typeof input.reported_total.value !== 'number') {
    throw new ResearchAnalysisContractError('reported_total.value must be numeric');
  }
  if (!Array.isArray(input.expected_driver_keys) || input.expected_driver_keys.length === 0) {
    throw new ResearchAnalysisContractError('expected_driver_keys requires at least one key');
  }
  if (!Array.isArray(input.drivers)) throw new ResearchAnalysisContractError('drivers must be an array');
  const toleranceRatio = input.tolerance_ratio ?? 0.01;
  if (!Number.isFinite(toleranceRatio) || toleranceRatio < 0) {
    throw new ResearchAnalysisContractError('tolerance_ratio must be a non-negative finite number');
  }

  const expected = new Set<string>();
  for (const [index, key] of input.expected_driver_keys.entries()) {
    requireText(key, `expected_driver_keys[${index}]`);
    if (expected.has(key)) throw new ResearchAnalysisContractError(`expected_driver_keys contains duplicate key: ${key}`);
    expected.add(key);
  }

  const supplied = new Set<string>();
  for (const [index, driver] of input.drivers.entries()) {
    requireText(driver.key, `drivers[${index}].key`);
    requireText(driver.label, `drivers[${index}].label`);
    if (!['volume', 'price', 'mix', 'other'].includes(driver.kind)) {
      throw new ResearchAnalysisContractError(`drivers[${index}].kind is invalid`);
    }
    if (supplied.has(driver.key)) throw new ResearchAnalysisContractError(`drivers contains duplicate key: ${driver.key}`);
    supplied.add(driver.key);
    validateObservation(driver.contribution, `drivers[${index}].contribution`);
    if (driver.contribution.period !== input.reporting_period) {
      throw new ResearchAnalysisContractError(`drivers[${index}].contribution.period must match reporting_period`);
    }
    if (driver.contribution.unit !== input.reported_total.unit || driver.contribution.basis !== input.reported_total.basis) {
      throw new ResearchAnalysisContractError(`drivers[${index}].contribution must match reported_total unit and basis`);
    }
    if (typeof driver.contribution.value !== 'number') {
      throw new ResearchAnalysisContractError(`drivers[${index}].contribution.value must be numeric`);
    }
  }

  const missingDriverKeys = [...expected].filter((key) => !supplied.has(key)).sort();
  const managementClaims = input.management_claims ?? [];
  const analystInferences = input.analyst_inferences ?? [];
  validateSourcedNotes(managementClaims, 'management_claims');
  validateSourcedNotes(analystInferences, 'analyst_inferences');

  let reconciliationStatus: 'reconciled' | 'unreconciled' | 'unavailable' = 'unavailable';
  let derivedTotal: number | null = null;
  let absoluteGap: number | null = null;
  if (missingDriverKeys.length === 0) {
    derivedTotal = input.drivers.reduce((sum, driver) => sum + (driver.contribution.value as number), 0);
    absoluteGap = input.reported_total.value - derivedTotal;
    const tolerance = Math.abs(input.reported_total.value) * toleranceRatio;
    reconciliationStatus = Math.abs(absoluteGap) <= tolerance ? 'reconciled' : 'unreconciled';
  }

  return {
    reporting_period: input.reporting_period,
    reported_total: input.reported_total,
    drivers: input.drivers,
    reconciliation_status: reconciliationStatus,
    derived_total: derivedTotal,
    absolute_gap: absoluteGap,
    missing_driver_keys: missingDriverKeys,
    management_claims: managementClaims.map((note) => ({ ...note, classification: 'management-claim' })),
    analyst_inferences: analystInferences.map((note) => ({ ...note, classification: 'analyst-inference' })),
  };
}

