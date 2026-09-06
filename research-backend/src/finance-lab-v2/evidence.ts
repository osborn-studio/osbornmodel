import { createHash } from 'node:crypto';

export class ResearchError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = 'ResearchError'; }
}
export function fail(code: string, message: string): never { throw new ResearchError(code, message); }
export function record(value: unknown, allowed: readonly string[], field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_INPUT', `${field} must be an object`);
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some(key => !allowed.includes(key))) fail('UNKNOWN_FIELD', `${field} contains unsupported fields`);
  return result;
}
export function text(value: unknown, field: string, max = 600): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('INVALID_INPUT', `${field} requires bounded nonempty text`);
  return value;
}
export function list(value: unknown, field: string, min = 0, max = 60): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail('INVALID_INPUT', `${field} requires ${min}–${max} items`);
  return value;
}
export function enumeration<T extends string>(value: unknown, options: readonly T[], field: string): T {
  if (!options.includes(value as T)) fail('INVALID_INPUT', `${field} has an unsupported value`);
  return value as T;
}
export function unique(values: string[], field: string): void {
  if (new Set(values).size !== values.length) fail('DUPLICATE_ID', `${field} contains duplicate identifiers`);
}
export function date(value: unknown, field: string): string {
  const result = text(value, field, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(Date.parse(result)) || new Date(result).toISOString().slice(0, 10) !== result) fail('INVALID_DATE', `${field} must be a real ISO calendar date`);
  return result;
}
export function canonicalJson(value: unknown): string {
  if (typeof value === 'number' && !Number.isFinite(value)) fail('NON_FINITE', 'Nonfinite numbers are not evidence');
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') fail('INVALID_INPUT', 'Only JSON values can be retained');
  return JSON.stringify(value);
}
// Node 22 SHA-256 API: https://nodejs.org/docs/latest-v22.x/api/crypto.html#cryptocreatehashalgorithm-options
export function hashValue(value: unknown): string { return createHash('sha256').update(canonicalJson(value)).digest('hex'); }

export interface SourceDocument { id: string; locator: string; date: string; text: string }
export interface SourcePacket { entity: string; asOf: string; currency: string; question: string; documents: SourceDocument[] }
export interface RetainedPacket extends Omit<SourcePacket, 'documents'> {
  documents: Array<SourceDocument & { hash: string; authenticity: 'user-supplied-unverified' }>;
  hash: string;
}
export function validatePacket(value: unknown): RetainedPacket {
  const input = record(value, ['entity', 'asOf', 'currency', 'question', 'documents'], 'packet');
  const asOf = date(input.asOf, 'asOf');
  const currency = text(input.currency, 'currency', 3);
  if (!/^[A-Z]{3}$/.test(currency)) fail('INVALID_CURRENCY', 'Use a three-letter currency or XXX for nonmonetary scope');
  const documents = list(input.documents, 'documents', 1, 16).map((raw, index) => {
    const doc = record(raw, ['id', 'locator', 'date', 'text'], `documents[${index}]`);
    const source: SourceDocument = { id: text(doc.id, 'document.id', 80), locator: text(doc.locator, 'document.locator', 300), date: date(doc.date, 'document.date'), text: text(doc.text, 'document.text', 60_000) };
    if (source.date > asOf) fail('AFTER_CUTOFF', 'Source publication date exceeds the research cutoff');
    return { ...source, hash: hashValue(source), authenticity: 'user-supplied-unverified' as const };
  });
  unique(documents.map(d => d.id), 'documents');
  if (documents.reduce((sum, doc) => sum + doc.text.length, 0) > 120_000) fail('BUDGET_EXCEEDED', 'Source packet exceeds 120,000 characters');
  const packet = { entity: text(input.entity, 'entity', 200), asOf, currency, question: text(input.question, 'question', 2000), documents };
  return { ...packet, hash: hashValue(packet) };
}

export const FACT_ROLES = ['actual', 'prior', 'consensus', 'guidance', 'forecast', 'policy', 'event', 'exposure', 'qualitative'] as const;
export type FactRole = typeof FACT_ROLES[number];
export interface Fact {
  id: string; entity: string; metric: string; period: string; unit: string; currency: string; basis: string;
  role: FactRole; value: number | string;
  /** Only when the supplied evidence explicitly names the comparison period. AI review checks the relation. */
  comparisonPeriod?: string;
  evidence: Array<{ sourceId: string; locator: string; quote: string; sourceHash: string; start: number; end: number }>;
  provenanceCheck: 'exact-span-only'; review: 'pending-ai-review';
}
export function validateFacts(value: unknown, packet: RetainedPacket): Fact[] {
  const facts = list(value, 'facts', 1, 60).map((raw, index) => {
    const item = record(raw, ['id', 'entity', 'metric', 'period', 'unit', 'currency', 'basis', 'role', 'value', 'evidence', 'comparisonPeriod'], `facts[${index}]`);
    const factValue = typeof item.value === 'number' ? item.value : text(item.value, 'fact.value', 1500);
    if (typeof factValue === 'number' && !Number.isFinite(factValue)) fail('NON_FINITE', 'Fact values must be finite');
    const currency = text(item.currency, 'fact.currency', 3);
    if (!/^[A-Z]{3}$/.test(currency)) fail('INVALID_CURRENCY', 'Facts require explicit currency (XXX for nonmonetary)');
    const role = enumeration(item.role, FACT_ROLES, 'fact.role');
    const period = text(item.period, 'fact.period', 80);
    if (role === 'event' && date(period, 'event.period') > packet.asOf) fail('AFTER_CUTOFF', 'Confirmed event date exceeds the research cutoff');
    return {
      id: text(item.id, 'fact.id', 80), entity: text(item.entity, 'fact.entity', 200), metric: text(item.metric, 'fact.metric', 100),
      period, unit: text(item.unit, 'fact.unit', 80), currency, basis: text(item.basis, 'fact.basis', 120), role, value: factValue,
      ...(item.comparisonPeriod === undefined ? {} : { comparisonPeriod: text(item.comparisonPeriod, 'fact.comparisonPeriod', 80) }),
      evidence: list(item.evidence, 'fact.evidence', 1, 4).map(rawEvidence => {
        const citation = record(rawEvidence, ['sourceId', 'locator', 'quote'], 'evidence');
        const sourceId = text(citation.sourceId, 'sourceId', 80);
        const source = packet.documents.find(doc => doc.id === sourceId);
        if (!source) fail('UNKNOWN_SOURCE', 'Fact cites a source outside the retained packet');
        const locator = text(citation.locator, 'locator', 300);
        if (locator !== source.locator) fail('INVALID_LOCATOR', 'Citation locator must equal the supplied document locator');
        const quote = text(citation.quote, 'quote', 3000);
        const start = source.text.indexOf(quote);
        if (start < 0) fail('QUOTE_NOT_FOUND', 'Fact quotation is not an exact source span');
        return { sourceId, locator, quote, sourceHash: source.hash, start, end: start + quote.length };
      }), provenanceCheck: 'exact-span-only' as const, review: 'pending-ai-review' as const,
    };
  });
  unique(facts.map(fact => fact.id), 'facts');
  return facts;
}
