/**
 * Content contracts for source-backed, single-page research briefs.
 *
 * The contracts constrain content before a host document renderer is called.
 * They do not generate a DOCX, fetch data, publish research, recommend a
 * security, or place a trade.
 */

import type { SourcedNote, SourcedObservation } from './sourced-types';

export type { SourcedObservation } from './sourced-types';

export class OnePagerContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OnePagerContractError';
  }
}

export interface LabeledObservation {
  label: string;
  observation: SourcedObservation;
}

function requireText(value: string, field: string, maxLength = 240): void {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new OnePagerContractError(`${field} is required`);
  }
  if (value.trim().length > maxLength) {
    throw new OnePagerContractError(`${field} exceeds the single-page content budget`);
  }
}

function requireDate(value: string, field: string): void {
  requireText(value, field, 32);
  if (!Number.isFinite(Date.parse(value))) {
    throw new OnePagerContractError(`${field} must be a valid date`);
  }
}

function requireSourceIds(sourceIds: string[], field: string): void {
  if (!Array.isArray(sourceIds) || sourceIds.length === 0 || sourceIds.some((id) => typeof id !== 'string' || id.trim() === '')) {
    throw new OnePagerContractError(`${field}.source_document_ids requires at least one source id`);
  }
}

function validateObservation(observation: SourcedObservation, field: string): void {
  if (!observation || (typeof observation.value !== 'number' && typeof observation.value !== 'string')) {
    throw new OnePagerContractError(`${field}.value must be a number or string`);
  }
  if (typeof observation.value === 'number' && !Number.isFinite(observation.value)) {
    throw new OnePagerContractError(`${field}.value must be finite`);
  }
  if (typeof observation.value === 'string') requireText(observation.value, `${field}.value`, 80);
  requireText(observation.unit, `${field}.unit`, 32);
  requireText(observation.period, `${field}.period`, 40);
  requireText(observation.basis, `${field}.basis`, 80);
  requireDate(observation.as_of, `${field}.as_of`);
  requireSourceIds(observation.source_document_ids, field);
}

function validateNote(note: SourcedNote, field: string): void {
  requireText(note.text, `${field}.text`, 220);
  requireSourceIds(note.source_document_ids, field);
}

function validateTextList(values: string[], field: string, min: number, max: number): void {
  if (!Array.isArray(values) || values.length < min || values.length > max) {
    throw new OnePagerContractError(`${field} must contain ${min}-${max} entries for a single-page brief`);
  }
  for (const [index, value] of values.entries()) requireText(value, `${field}[${index}]`, 160);
}

function validateNotes(notes: SourcedNote[], field: string, min: number, max: number): void {
  if (!Array.isArray(notes) || notes.length < min || notes.length > max) {
    throw new OnePagerContractError(`${field} must contain ${min}-${max} entries for a single-page brief`);
  }
  for (const [index, note] of notes.entries()) validateNote(note, `${field}[${index}]`);
}

function validateMetrics(metrics: LabeledObservation[], field: string, min: number, max: number): void {
  if (!Array.isArray(metrics) || metrics.length < min || metrics.length > max) {
    throw new OnePagerContractError(`${field} must contain ${min}-${max} entries for a single-page brief`);
  }
  const labels = new Set<string>();
  for (const [index, metric] of metrics.entries()) {
    requireText(metric.label, `${field}[${index}].label`, 48);
    if (labels.has(metric.label)) throw new OnePagerContractError(`${field} contains duplicate label: ${metric.label}`);
    labels.add(metric.label);
    validateObservation(metric.observation, `${field}[${index}].observation`);
  }
}

function collectSources(...groups: Array<Array<{ source_document_ids: string[] }> | undefined>): string[] {
  const ids = new Set<string>();
  for (const group of groups) {
    for (const item of group ?? []) {
      for (const id of item.source_document_ids) ids.add(id);
    }
  }
  return [...ids].sort();
}

export function buildCompanyOnePager(input: {
  company: { name: string; ticker: string };
  as_of: string;
  audience: string;
  summary: SourcedNote;
  key_metrics: LabeledObservation[];
  valuation: LabeledObservation[];
  catalysts: SourcedNote[];
  risks: SourcedNote[];
  open_questions: string[];
  data_gaps: string[];
}): typeof input & {
  kind: 'company-onepager';
  page_limit: 1;
  document_status: 'draft';
  valuation_status: 'available' | 'unavailable';
  source_document_ids: string[];
  trade_action: 'none';
} {
  requireText(input.company?.name, 'company.name', 80);
  requireText(input.company?.ticker, 'company.ticker', 24);
  requireDate(input.as_of, 'as_of');
  requireText(input.audience, 'audience', 80);
  validateNote(input.summary, 'summary');
  validateMetrics(input.key_metrics, 'key_metrics', 1, 4);
  validateMetrics(input.valuation, 'valuation', 0, 2);
  validateNotes(input.catalysts, 'catalysts', 1, 3);
  validateNotes(input.risks, 'risks', 1, 3);
  validateTextList(input.open_questions, 'open_questions', 1, 2);
  validateTextList(input.data_gaps, 'data_gaps', 1, 3);

  return {
    ...input,
    kind: 'company-onepager',
    page_limit: 1,
    document_status: 'draft',
    valuation_status: input.valuation.length > 0 ? 'available' : 'unavailable',
    source_document_ids: collectSources(
      [input.summary],
      input.key_metrics.map((metric) => metric.observation),
      input.valuation.map((metric) => metric.observation),
      input.catalysts,
      input.risks,
    ),
    trade_action: 'none',
  };
}

