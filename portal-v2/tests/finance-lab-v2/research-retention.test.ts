import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createResearchRetention, RESEARCH_RELEASE_DIGEST } from '../../lib/finance-lab-v2/research-retention/service';
import { runGroundedResearch } from '../../lib/finance-lab-v2/research-source/finance-lab-v2/engine';
import { RESEARCH_METHODS } from '../../lib/finance-lab-v2/research-source/finance-lab-v2/methods';
import { hashValue } from '../../lib/finance-lab-v2/research-source/finance-lab-v2/evidence';
import type { RunDetail } from '../../lib/runs/history';
import type { RecordRunInput, StoredRun } from '../../lib/runs/service';

const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const skill = 'equity.stock-analysis';
async function artifact() {
  const input = { skillId: skill, mode: 'user', packet: { entity: 'DEMO', asOf: '2026-03-31', currency: 'USD', question: 'Assess the evidence <script>bad()</script>', documents: [{ id: 's', locator: 'Release p1', date: '2026-02-01', text: 'DEMO FY2025 revenue was USD 120 million.' }] } };
  const facts = [{ id: 'f1', entity: 'DEMO', metric: 'revenue', value: 120, unit: 'million', currency: 'USD', period: 'FY2025', basis: 'GAAP annual', role: 'actual', evidence: [{ sourceId: 's', locator: 'Release p1', quote: input.packet.documents[0].text }] }];
  const items = RESEARCH_METHODS[skill].obligations.map((kind, i) => ({ id: `a${i}`, kind, statement: 'Revenue scale alone cannot establish sustainable returns; customer retention and cost evidence are absent.', label: 'inference', factIds: ['f1'], calculationIds: [], assumptionIds: [], counterevidenceFactIds: [], falsifier: 'Comparable disclosures show poor retention and contracting margins.', availability: 'available', missingEvidence: ['No contrary operating evidence supplied.'] }));
  let calls = 0;
  const result = await runGroundedResearch(input, {
    primary: { name: 'stub-primary', model: 'test-primary', generate: async () => JSON.stringify(calls++ ? { items, assumptions: [], missingEvidence: ['No valuation inputs supplied.'] } : { facts, missingEvidence: [], sourceWarnings: [] }) },
    verifier: { name: 'stub-reviewer', model: 'test-reviewer', generate: async () => JSON.stringify({ sourceSafety: 'safe', sourceWarnings: [], findings: [...facts, ...items].map(f => ({ targetId: f.id, verdict: 'supported', reason: 'Limited assertion matches the retained source and explicitly stated gaps.', sourceIds: ['s'] })), rubric: RESEARCH_METHODS[skill].obligations.map(kind => ({ kind, verdict: 'satisfied', reason: 'Conditional analysis makes the missing operating evidence explicit.' })) }) },
  });
  const base = { schema: 'finance-research-artifact/v2', jobId: randomUUID(), ownerId: owner, skillId: skill, version: '2.0.0-supplied-source', input, inputHash: hashValue(input), status: 'done', result };
  return { ...base, artifactHash: hashValue(base), reportAvailable: true };
}
function harness(options: { activeVersion?: string; commitThenDisconnect?: boolean; recordFailure?: boolean; eventFailure?: boolean } = {}) {
  const rows: RunDetail[] = [], inputs: RecordRunInput[] = [], events: unknown[] = [];
  const toStored = (r: RunDetail) => ({ ...r, requestHash: r.hashes.request }) as StoredRun;
  const service = createResearchRetention({
    runs: {
      async findByIdempotency(user, model, key) { const i = inputs.findIndex(x => x.userId === user && x.modelId === model && x.idempotencyKey === key); return i < 0 ? null : toStored(rows[i]); },
      async probeActiveVersion() { return options.activeVersion ?? '2.0.0'; },
      async record(x) {
        if (options.recordFailure) throw new Error('database unavailable');
        inputs.push(structuredClone(x));
        const row = { ...x, id: randomUUID(), modelName: x.modelId, modelVersion: x.expectedVersion, versionStatus: 'active', engineArtifactDigest: RESEARCH_RELEASE_DIGEST, createdAt: '2026-09-05T10:00:00.000Z', completedAt: '2026-09-05T10:00:00.000Z', hashes: { request: x.requestHash, input: x.inputHash, output: x.outputHash, config: x.configHash, snapshots: x.snapshotSetHash, provenance: x.provenanceHash, executionManifest: x.executionManifestHash }, missingProvenance: [], replayDiff: [], replayUnavailableReason: null, parentRunId: null, workflowRevision: null } as RunDetail;
        rows.push(structuredClone(row));
        if (options.commitThenDisconnect) throw new Error('connection lost after commit');
        return toStored(row);
      },
    },
    history: { async getOwn(user, id) { return structuredClone(rows.find(r => r.id === id && r.userId === user) ?? null); }, async listOwn(q) { return structuredClone(rows.filter(r => r.modelId === q.modelId).slice(0, q.limit + 1)); } },
    events: { async append(e) { if (options.eventFailure) throw new Error('event store unavailable'); events.push(e); } },
    now: () => new Date('2026-09-05T11:00:00.000Z'),
  });
  return { service, rows, inputs, events };
}
describe('completed research retention in model_runs', () => {
  it('retains the original packet/result and reuses exactly one owned snapshot', async () => {
    const a = await artifact(), h = harness();
    const first = await h.service.retain(owner, skill, a), second = await h.service.retain(owner, skill, a);
    expect(second.runId).toBe(first.runId); expect(h.inputs).toHaveLength(1);
    expect(first.input).toEqual(a.input); expect(first.outputHash).toBe(a.result.outputHash);
    expect(first.reviewStatus).toBe('needs-human-review');
    expect(h.inputs[0].provenanceStatus).toBe('partial');
    const listed=(await h.service.list(owner, skill, {})).runs;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({id:first.runId,runId:first.runId,entity:'DEMO',reviewStatus:'needs-human-review'});
    expect(listed[0]).not.toHaveProperty('input');expect(listed[0]).not.toHaveProperty('artifact');expect(listed[0]).not.toHaveProperty('result');
    expect(JSON.stringify(listed).length).toBeLessThan(2048);
    expect((await h.service.get(owner,skill,listed[0].runId)).artifactHash).toBe(first.artifactHash);
  });
  it('rejects wrong owner, wrong skill, unfinished and malformed artifacts before a write', async () => {
    const a = await artifact(), h = harness();
    for (const [user, id, bad] of [[other, skill, a], [owner, 'research.macro-report', a], [owner, skill, { ...a, status: 'running' }], [owner, skill, { ...a, fabricatedVerified: true }]] as const) await expect(h.service.retain(user, id, bad)).rejects.toThrow();
    expect(h.inputs).toHaveLength(0);
  });
  it('rejects rehashed forged evidence and numerical summaries, not just stale hashes', async () => {
    for (const mutate of [(a: Awaited<ReturnType<typeof artifact>>) => { a.result.facts[0].evidence[0].sourceHash = 'a'.repeat(64); }, (a: Awaited<ReturnType<typeof artifact>>) => { a.result.coverage.factCount = 99; }]) {
      const a = await artifact(); mutate(a);
      a.result.outputHash = hashValue(Object.fromEntries(Object.entries(a.result).filter(([key]) => key !== 'outputHash')));
      a.artifactHash = hashValue(Object.fromEntries(Object.entries(a).filter(([key]) => !['artifactHash', 'reportAvailable'].includes(key))));
      await expect(harness().service.retain(owner, skill, a)).rejects.toThrow();
    }
  });
  it('rejects a changed valid artifact using the same job identity', async () => {
    const h = harness(), a = await artifact(); await h.service.retain(owner, skill, a);
    const b = await artifact(); b.jobId = a.jobId; b.result.runtime.primary.name = 'another-runtime';
    b.result.outputHash = hashValue(Object.fromEntries(Object.entries(b.result).filter(([key]) => key !== 'outputHash')));
    b.artifactHash = hashValue(Object.fromEntries(Object.entries(b).filter(([key]) => !['artifactHash', 'reportAvailable'].includes(key))));
    await expect(h.service.retain(owner, skill, b)).rejects.toMatchObject({ status: 409 }); expect(h.inputs).toHaveLength(1);
  });
  it('fails closed for cross-owner/skill reads and independently tampered stored columns', async () => {
    const h = harness(), saved = await h.service.retain(owner, skill, await artifact());
    await expect(h.service.get(other, skill, saved.runId)).rejects.toMatchObject({ status: 404 });
    await expect(h.service.get(owner, 'research.macro-report', saved.runId)).rejects.toMatchObject({ status: 404 });
    h.rows[0].effectiveInput.entity = 'FORGED';
    await expect(h.service.get(owner, skill, saved.runId)).rejects.toMatchObject({ status: 409 });
    await expect(h.service.event(owner, skill, saved.runId, { kind: 'feedback', rating: 'helpful', comment: '' })).rejects.toThrow(); expect(h.events).toHaveLength(0);
  });
  it('exports immutable escaped content and appends validated feedback without changing the run', async () => {
    const h = harness(), saved = await h.service.retain(owner, skill, await artifact()), before = structuredClone(h.rows);
    const html = await h.service.event(owner, skill, saved.runId, { kind: 'export', format: 'html' });
    expect(html.artifact).not.toContain('<script>'); expect(html.artifact).toContain('&lt;script&gt;');
    const json = await h.service.event(owner, skill, saved.runId, { kind: 'export', format: 'json' });
    expect(JSON.parse(json.artifact!).artifactHash).toBe(saved.artifactHash);
    await h.service.event(owner, skill, saved.runId, { kind: 'feedback', rating: 'helpful', comment: 'Source limitation was useful.' });
    expect(h.events).toHaveLength(3); expect(h.rows).toEqual(before);
    await expect(h.service.event(owner, skill, saved.runId, { kind: 'export', format: 'csv' })).rejects.toThrow();
    await expect(h.service.list(owner, skill, { limit: 1000 })).rejects.toThrow();
  });
  it.each(['modelVersion', 'engineArtifactDigest', 'result', 'runtimeManifest', 'hashes', 'sourceReferences', 'context', 'versionTuple', 'resultDisplaySummary', 'completedAt'] as const)('refuses independently corrupted %s before export', async field => {
    const h = harness(), saved = await h.service.retain(owner, skill, await artifact());
    (h.rows[0] as unknown as Record<string, unknown>)[field] = field === 'completedAt' ? 'not-a-date' : null;
    await expect(h.service.event(owner, skill, saved.runId, { kind: 'export', format: 'json' })).rejects.toMatchObject({ status: 409 });
    expect(h.events).toHaveLength(0);
  });
  it('rejects event timestamps predating completion and invalid pagination', async () => {
    const h = harness(), saved = await h.service.retain(owner, skill, await artifact());
    h.rows[0].completedAt = '2026-09-05T12:00:00.000Z';
    await expect(h.service.event(owner, skill, saved.runId, { kind: 'feedback', rating: 'helpful', comment: '' })).rejects.toMatchObject({ status: 409 });
    await expect(h.service.list(owner, skill, { cursor: 'not-a-cursor' })).rejects.toThrow();
    await expect(h.service.event(owner, skill, saved.runId, { kind: 'feedback', rating: 'helpful', comment: 'x'.repeat(2001) })).rejects.toThrow();
    expect(h.events).toHaveLength(0);
  });
  it('recovers an uncertain commit through the owner-scoped idempotency record', async () => {
    const h = harness({ commitThenDisconnect: true }), a = await artifact();
    const saved = await h.service.retain(owner, skill, a);
    expect(saved.artifactHash).toBe(a.artifactHash); expect(h.inputs).toHaveLength(1);
  });
  it('fails closed on an unavailable release, failed commit, or failed event append', async () => {
    const a = await artifact(), wrong = harness({ activeVersion: '1.0.0' });
    await expect(wrong.service.retain(owner, skill, a)).rejects.toMatchObject({ status: 503 }); expect(wrong.inputs).toHaveLength(0);
    await expect(harness({ recordFailure: true }).service.retain(owner, skill, a)).rejects.toMatchObject({ status: 503 });
    const h = harness({ eventFailure: true }), saved = await h.service.retain(owner, skill, a);
    await expect(h.service.event(owner, skill, saved.runId, { kind: 'export', format: 'json' })).rejects.toThrow(); expect(h.events).toHaveLength(0);
  });
});
