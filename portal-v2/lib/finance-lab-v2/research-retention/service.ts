import 'server-only';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { RunStore, RecordRunInput } from '@/lib/runs/service';
import type { RunDetail, RunListItem } from '@/lib/runs/history';
import { decodeRunCursor, encodeRunCursor, type RunHistoryQuery } from '@/lib/runs/history-store';
import { TrialEventInputSchema, TrialEventSchema, type TrialEvent } from '@/lib/playground/trial-contract';
import { isResearchSkill } from '../catalog';
import { canonicalJson, hashValue } from '../research-source/finance-lab-v2/evidence';
import { renderResearchHtml } from '../research-source/finance-lab-v2/render';
import { validateArtifact, RetentionError, type ResearchArtifact } from './artifact';
import { RESEARCH_RELEASE_DIGEST } from './release';
export { RESEARCH_RELEASE_DIGEST, RetentionError };
export interface SavedResearch {
  runId: string; jobId: string; skillId: string; modelId: string; version: '2.0.0'; createdAt: string; completedAt: string;
  input: ResearchArtifact['input']; artifact: ResearchArtifact; result: ResearchArtifact['result'];
  artifactHash: string; inputHash: string; outputHash: string; mode: ResearchArtifact['result']['mode']; reviewStatus: 'needs-human-review';
}
export interface RetentionPorts {
  runs: RunStore;
  history: { getOwn(userId: string, runId: string): Promise<RunDetail | null>; listOwn(query: RunHistoryQuery): Promise<RunListItem[]> };
  events: { append(event: TrialEvent): Promise<void> };
  now?: () => Date;
}
export function researchModelId(skillId: string): string {
  if (!isResearchSkill(skillId)) throw new RetentionError(422, 'UNKNOWN_RESEARCH_SKILL');
  return `finance-lab-research-${skillId.replaceAll('.', '-')}`;
}
const digest = (v: unknown) => `sha256:${hashValue(v)}`;
const identical = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
function identity(userId: string, skillId: string) { z.string().uuid().parse(userId); return researchModelId(skillId); }
function recordFor(a: ResearchArtifact): RecordRunInput {
  const modelId = researchModelId(a.skillId), r = a.result;
  const input = { skillId: a.skillId, entity: r.packet.entity, asOf: r.packet.asOf, currency: r.packet.currency, mode: r.mode, packetHash: r.packet.hash, inputHash: a.inputHash };
  const config = { retentionVersion: '2.0.0', engineVersion: a.version, engineArtifactDigest: RESEARCH_RELEASE_DIGEST };
  const sources = r.packet.documents.map(d => ({ id: d.id, locator: d.locator, date: d.date, hash: d.hash, authenticity: d.authenticity }));
  const runtimeManifest = { financeLabResearch: { schema: 'finance-lab-research-retention/v2', artifact: a, releaseDigest: RESEARCH_RELEASE_DIGEST } };
  const summary = { ...r.coverage, calculationCount: r.calculations.filter(c => c.status === 'calculated').length, analyticalItemCount: r.analysis.items.length };
  const result = { outputs: summary, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [], warnings: r.limitations, financeLabResearch: r };
  return {
    userId: a.ownerId, modelId, expectedVersion: '2.0.0', idempotencyKey: `research:${hashValue({ userId: a.ownerId, skillId: a.skillId, jobId: a.jobId })}`,
    status: 'succeeded', submittedInput: input, effectiveInput: input, defaultsApplied: {}, effectiveConfig: config,
    requestHash: digest(a), inputHash: digest(input), outputHash: digest(result), configHash: digest(config), snapshotSetHash: digest(sources), provenanceHash: digest({ artifactHash: a.artifactHash, inputHash: a.inputHash, outputHash: r.outputHash, sources }), executionManifestHash: digest(runtimeManifest),
    result, resultDisplaySummary: summary, inputSchemaVersion: '2.0.0', outputSchemaVersion: '2.0.0', runtimeManifest,
    replayOfRunId: null, replayResult: 'not_requested', provenanceStatus: 'partial', errorCode: null, errorStage: null, safeErrorMessage: null,
    correlationId: a.jobId, skillId: a.skillId, runtimeKind: 'model', context: { mode: r.mode, jobId: a.jobId, reviewStatus: r.status },
    versionTuple: { model: '2.0.0', researchEngine: a.version, retentionDigest: RESEARCH_RELEASE_DIGEST },
    checks: [{ code: 'retained-structure-provenance-arithmetic', passed: true, scope: 'not-semantic-or-human-verification' }], warnings: r.limitations, sourceReferences: sources,
  };
}
function inspect(row: RunDetail | null, userId: string, skillId: string): SavedResearch {
  if (!row || row.userId !== userId || row.skillId !== skillId || row.modelId !== researchModelId(skillId)) throw new RetentionError(404, 'RESEARCH_RUN_NOT_FOUND');
  try {
    const namespace = row.runtimeManifest.financeLabResearch as Record<string, unknown> | undefined;
    const a = validateArtifact(namespace?.artifact), expected = recordFor(a);
    if (a.ownerId !== userId || a.skillId !== skillId || row.modelVersion !== '2.0.0' || !['active', 'retired'].includes(row.versionStatus) || row.engineArtifactDigest !== RESEARCH_RELEASE_DIGEST || row.status !== 'succeeded' || !row.completedAt || !Number.isFinite(Date.parse(row.createdAt)) || Date.parse(row.completedAt) < Date.parse(row.createdAt) || !Number.isFinite(Date.parse(row.completedAt))) throw new Error('metadata');
    const fields = ['submittedInput', 'effectiveInput', 'defaultsApplied', 'effectiveConfig', 'result', 'resultDisplaySummary', 'inputSchemaVersion', 'outputSchemaVersion', 'runtimeManifest', 'provenanceStatus', 'replayOfRunId', 'replayResult', 'errorCode', 'errorStage', 'safeErrorMessage', 'runtimeKind', 'context', 'versionTuple', 'checks', 'warnings', 'sourceReferences'] as const;
    if (fields.some(key => !identical(row[key], expected[key]))) throw new Error('columns');
    if (!identical(row.hashes, { request: expected.requestHash, input: expected.inputHash, output: expected.outputHash, config: expected.configHash, snapshots: expected.snapshotSetHash, provenance: expected.provenanceHash, executionManifest: expected.executionManifestHash })) throw new Error('hashes');
    return { runId: row.id, jobId: a.jobId, skillId, modelId: row.modelId, version: '2.0.0', createdAt: row.createdAt, completedAt: row.completedAt, input: a.input, artifact: a, result: a.result, artifactHash: a.artifactHash, inputHash: a.inputHash, outputHash: a.result.outputHash, mode: a.result.mode, reviewStatus: 'needs-human-review' };
  } catch { throw new RetentionError(409, 'RESEARCH_INTEGRITY_FAILED'); }
}
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!); }
export function createResearchRetention(ports: RetentionPorts) {
  async function get(userId: string, skillId: string, runId: string): Promise<SavedResearch> {
    identity(userId, skillId); z.string().uuid().parse(runId);
    const row = await ports.history.getOwn(userId, runId);
    if (row && row.id !== runId) throw new RetentionError(409, 'RESEARCH_INTEGRITY_FAILED');
    return inspect(row, userId, skillId);
  }
  return {
    get,
    async retain(userId: string, skillId: string, raw: unknown): Promise<SavedResearch> {
      const modelId = identity(userId, skillId), a = validateArtifact(raw);
      if (a.ownerId !== userId || a.skillId !== skillId) throw new RetentionError(404, 'RESEARCH_RUN_NOT_FOUND');
      const input = recordFor(a);
      const recover = async () => {
        const existing = await ports.runs.findByIdempotency(userId, modelId, input.idempotencyKey);
        if (!existing) return null;
        const saved = await get(userId, skillId, existing.id);
        if (saved.artifactHash !== a.artifactHash) throw new RetentionError(409, 'IDEMPOTENCY_CONFLICT');
        return saved;
      };
      const existing = await recover(); if (existing) return existing;
      if (await ports.runs.probeActiveVersion(modelId) !== '2.0.0') throw new RetentionError(503, 'RESEARCH_VERSION_UNAVAILABLE');
      let id: string;
      try { id = (await ports.runs.record(input)).id; }
      catch { const raced = await recover(); if (raced) return raced; throw new RetentionError(503, 'RESEARCH_RETENTION_FAILED'); }
      const saved = await get(userId, skillId, id);
      if (saved.artifactHash !== a.artifactHash) throw new RetentionError(409, 'IDEMPOTENCY_CONFLICT');
      return saved;
    },
    async list(userId: string, skillId: string, raw: { cursor?: string; limit?: number } = {}) {
      const modelId = identity(userId, skillId), options = z.object({ cursor: z.string().min(1).max(512).optional(), limit: z.number().int().min(1).max(50).default(25) }).strict().parse(raw);
      const cursor = options.cursor ? decodeRunCursor(options.cursor) : null;
      if (options.cursor && !cursor) throw new RetentionError(422, 'INVALID_CURSOR');
      const rows = await ports.history.listOwn({ modelId, from: null, to: null, cursor, limit: options.limit });
      const page = rows.slice(0, options.limit);
      const saved = await Promise.all(page.map(row => get(userId, skillId, row.id)));
      // Do not return entire source packets in a history menu: 25 full artifacts can
      // exceed the hosting response limit. Selecting a row performs a full owner read.
      const runs = saved.map(run => ({ id: run.runId, runId: run.runId, jobId: run.jobId, skillId: run.skillId,
        modelId: run.modelId, version: run.version, createdAt: run.createdAt, completedAt: run.completedAt,
        mode: run.mode, reviewStatus: run.reviewStatus, entity: run.result.packet.entity, coverage: run.result.coverage }));
      return { runs, nextCursor: rows.length > options.limit && page.length ? encodeRunCursor(page[page.length - 1]) : null };
    },
    async event(userId: string, skillId: string, runId: string, raw: unknown): Promise<{ eventId: string; artifact?: string; contentType?: string }> {
      const payload = TrialEventInputSchema.parse(raw);
      if (payload.kind === 'export' && payload.format === 'csv') throw new RetentionError(422, 'UNSUPPORTED_RESEARCH_EXPORT');
      const saved = await get(userId, skillId, runId);
      const event = TrialEventSchema.parse({ eventId: randomUUID(), runId, actorId: userId, occurredAt: (ports.now?.() ?? new Date()).toISOString(), payload });
      if (Date.parse(event.occurredAt) < Date.parse(saved.completedAt)) throw new RetentionError(409, 'RESEARCH_EVENT_TIME_INVALID');
      let artifact: string | undefined, contentType: string | undefined;
      if (payload.kind === 'export') {
        const json = JSON.stringify(saved, null, 2);
        artifact = payload.format === 'json' ? json : renderResearchHtml(saved.result, { runId }).replace('</body>', `<section><h2>Immutable Model snapshot</h2><p>Retained content only; no regeneration. Hashes are integrity checks, not proof of source authenticity.</p><details><summary>Full retained input, result and model metadata</summary><pre>${escapeHtml(json)}</pre></details></section></body>`);
        contentType = payload.format === 'json' ? 'application/json' : 'text/html; charset=utf-8';
      }
      await ports.events.append(event);
      return { eventId: event.eventId, ...(artifact !== undefined ? { artifact, contentType } : {}) };
    },
  };
}
