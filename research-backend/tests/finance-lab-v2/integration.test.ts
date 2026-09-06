import { describe, expect, it, vi } from 'vitest';
import { Db } from '../../src/db';
import { createApp } from '../../src/routes';
import { runJob } from '../../src/pipeline/run';
import { getTask, listTasks } from '../../src/tasks/registry';
import { FINANCE_ARTIFACT_SECTION, parseFinanceArtifact } from '../../src/tasks/finance-lab-v2';
import { RESEARCH_METHODS } from '../../src/finance-lab-v2/methods';
import { getResearchSample } from '../../src/finance-lab-v2/samples';
import type { GenerateRequest } from '../../src/providers/types';
import { validateResearchResult } from '../../src/finance-lab-v2/result';
import { hashValue } from '../../src/finance-lab-v2/evidence';

const skillId = 'equity.stock-analysis';
const taskType = `finance-lab:${skillId}`;
const input = { skillId, mode: 'user', packet: { entity: 'DEMO', asOf: '2026-03-31', currency: 'USD', question: 'Review supplied revenue.', documents: [{ id: 's', locator: 'p.1', date: '2026-02-01', text: 'DEMO FY2025 revenue was USD 120 million.' }] } };
function cloudStubs() {
  const primary = { name: 'primary-test', generate: vi.fn(async (req: GenerateRequest) => {
    if (req.system?.includes('Extract source-grounded facts')) return JSON.stringify({ facts: [{ id: 'f1', entity: 'DEMO', metric: 'revenue', value: 120, unit: 'million', currency: 'USD', period: 'FY2025', basis: 'GAAP annual', role: 'actual', evidence: [{ sourceId: 's', locator: 'p.1', quote: input.packet.documents[0].text }] }], missingEvidence: ['Missing income and cash flow.'], sourceWarnings: [] });
    return JSON.stringify({ assumptions: [], missingEvidence: ['Sparse packet.'], items: RESEARCH_METHODS[skillId].obligations.map((kind, i) => ({ id: `a${i}`, kind, statement: 'The supplied revenue fact alone is insufficient to resolve this analytical question.', label: 'inference', factIds: ['f1'], calculationIds: [], assumptionIds: [], counterevidenceFactIds: [], falsifier: 'Supply a comparable financial and customer disclosure.', availability: 'unavailable', missingEvidence: ['Comparable financial and customer disclosures.'] })) });
  }) };
  const verifier = { name: 'reviewer-test', generate: vi.fn(async (req: GenerateRequest) => {
    const parsed = JSON.parse(req.prompt);
    return JSON.stringify({ sourceSafety: 'safe', sourceWarnings: [], findings: parsed.targetIds.map((targetId: string) => ({ targetId, verdict: 'supported', reason: 'Sourced or explicitly unavailable.', sourceIds: ['s'] })), rubric: RESEARCH_METHODS[skillId].obligations.map(kind => ({ kind, verdict: 'insufficient-evidence', reason: 'Honest limited evidence.' })) });
  }) };
  const legacy = () => ({ name: 'legacy-must-not-be-used', generate: vi.fn(async () => { throw Error('Finance reached legacy provider'); }) });
  return { financeResearch: { primary, verifier }, primary: legacy(), verifier: legacy(), search: undefined, jobTimeoutMs: 5000 };
}
const headers = { Authorization: 'Bearer secret', 'x-osborn-actor-id': 'owner-a', 'x-osborn-actor-role': 'user', 'x-osborn-finance-skill': skillId, 'Content-Type': 'application/json' };
describe('finance research on existing durable job path', () => {
  it.each([[60000, 60000], [900000, 540000]])('caps the finance deadline by the job limit: %i → %i', async (jobTimeoutMs, expected) => {
    const db = new Db(':memory:'); const job = db.createResearchJob(taskType, 'DEMO', JSON.stringify(input), 'owner-a');
    const timers = vi.spyOn(globalThis, 'setTimeout');
    try {
      await runJob(job.id, { db, ...cloudStubs(), jobTimeoutMs });
      expect(timers.mock.calls.some(call => call[1] === expected)).toBe(true);
      expect(db.getJob(job.id)?.status).toBe('done');
    } finally { timers.mockRestore(); }
  });
  it('fails closed without a finance pair and never falls back to legacy providers', async () => {
    const db = new Db(':memory:'); const job = db.createResearchJob(taskType, 'DEMO', JSON.stringify(input), 'owner-a');
    const deps = cloudStubs();
    await runJob(job.id, { ...deps, db, financeResearch: undefined });
    expect(db.getJob(job.id)?.status).toBe('failed');
    expect(db.getJob(job.id)?.error).toContain('PROVIDER_CONFIGURATION_REQUIRED');
    expect(deps.primary.generate).not.toHaveBeenCalled(); expect(deps.verifier.generate).not.toHaveBeenCalled();
    expect(db.listSections(job.id)).toEqual([]); expect(db.getReport(job.id)).toBeUndefined();
  });
  it('registers fourteen exact canonical tasks without changing the legacy six task menu', () => {
    expect(listTasks()).toHaveLength(6);
    for (const id of Object.keys(RESEARCH_METHODS)) expect(getTask(`finance-lab:${id}`)?.id).toBe(`finance-lab:${id}`);
    expect(getTask('finance-lab:unsupported')).toBeUndefined();
    expect(getTask(taskType)?.validateInput({ ...input, skillId: 'research.macro-report' }).ok).toBe(false);
  });
  it('catalog is authenticated and returns frozen source packet with explicit version and sample lineage', async () => {
    const db = new Db(':memory:'); const app = createApp({ db, apiKey: 'secret' });
    expect((await app.request(`/finance-lab/catalog?skillId=${skillId}`)).status).toBe(401);
    const res = await app.request(`/finance-lab/catalog?skillId=${skillId}`, { headers });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ skillId, version: '2.0.0-supplied-source', ...getResearchSample(skillId) });
  });
  it('persists structured artifact plus immutable escaped report through existing SectionRow and preserves input', async () => {
    const db = new Db(':memory:');
    const job = db.createResearchJob(taskType, 'DEMO', JSON.stringify(input), 'owner-a');
    const deps = { db, ...cloudStubs() };
    await runJob(job.id, deps);
    expect(db.getJob(job.id)?.status).toBe('done');
    const sections = db.listSections(job.id);
    expect(sections).toHaveLength(1);
    expect(sections[0].title).toBe(FINANCE_ARTIFACT_SECTION);
    const artifact = parseFinanceArtifact(sections[0].draft_md, job);
    expect(artifact.input).toEqual(input);
    expect(artifact.result.runtime.modelIndependence).toBe('not-established');
    expect(db.getReport(job.id)).toContain('AI evidence review; not human verification');
    const oldHash = artifact.result.outputHash;
    await runJob(job.id, deps);
    expect(deps.financeResearch.primary.generate).toHaveBeenCalledTimes(2);
    expect(deps.primary.generate).not.toHaveBeenCalled(); expect(deps.verifier.generate).not.toHaveBeenCalled();
    expect(parseFinanceArtifact(db.listSections(job.id)[0].draft_md, job).result.outputHash).toBe(oldHash);
  });
  it('protects finance metadata, artifact, report, cancel and list even from another admin or service context', async () => {
    const db = new Db(':memory:'); const job = db.createResearchJob(taskType, 'DEMO', JSON.stringify(input), 'owner-a');
    await runJob(job.id, { db, ...cloudStubs() });
    const app = createApp({ db, apiKey: 'secret', cancel: () => true });
    for (const scope of [{ ...headers, 'x-osborn-actor-id': 'owner-b' }, { ...headers, 'x-osborn-actor-id': 'admin-b', 'x-osborn-actor-role': 'admin' }, { Authorization: 'Bearer secret' }]) {
      for (const suffix of ['', '/finance-artifact', '/report']) expect((await app.request(`/jobs/${job.id}${suffix}`, { headers: scope })).status).toBe(404);
      expect((await app.request(`/jobs/${job.id}/cancel`, { method: 'POST', headers: scope })).status).toBe(404);
      expect((await (await app.request('/jobs', { headers: scope })).json()).jobs).toEqual([]);
    }
    const res = await app.request(`/jobs/${job.id}/finance-artifact?skillId=${skillId}`, { headers });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ jobId: job.id, skillId, reportAvailable: true, status: 'done', input });
    expect((await app.request(`/jobs/${job.id}/finance-artifact?skillId=research.macro-report`, { headers })).status).toBe(404);
  });
  it('rejects finance submission without owner, while owner input is validated before enqueue', async () => {
    const db = new Db(':memory:'); const enqueue = vi.fn(); const app = createApp({ db, apiKey: 'secret', enqueue });
    const body = JSON.stringify({ taskType, input });
    expect((await app.request('/jobs', { method: 'POST', headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' }, body })).status).toBe(403);
    const submitted = await app.request('/jobs', { method: 'POST', headers, body });
    expect(submitted.status).toBe(201);
    const jobId = (await submitted.json()).jobId;
    expect(db.getJob(jobId)?.owner_id).toBe('owner-a');
    expect((await app.request(`/jobs/${jobId}/finance-artifact`, { headers })).status).toBe(409);
    expect((await app.request('/jobs', { method: 'POST', headers, body: JSON.stringify({ taskType, input: { ...input, execute: 'publish' } }) })).status).toBe(400);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
  it('legacy proxy actor headers alone cannot bypass exact finance-skill context', async () => {
    const db = new Db(':memory:'); const enqueue = vi.fn(); const app = createApp({ db, apiKey: 'secret', enqueue });
    const { 'x-osborn-finance-skill': _ignored, ...legacy } = headers;
    expect((await app.request('/jobs', { method: 'POST', headers: legacy, body: JSON.stringify({ taskType, input }) })).status).toBe(403);
    expect((await app.request(`/finance-lab/catalog?skillId=${skillId}`, { headers: legacy })).status).toBe(403);
    const job = db.createResearchJob(taskType, 'DEMO', JSON.stringify(input), 'owner-a');
    for (const suffix of ['', '/report', '/finance-artifact']) expect((await app.request(`/jobs/${job.id}${suffix}`, { headers: legacy })).status).toBe(404);
    expect((await app.request(`/jobs/${job.id}/cancel`, { method: 'POST', headers: legacy })).status).toBe(404);
    expect((await (await app.request('/jobs', { headers: legacy })).json()).jobs).toEqual([]);
  });
  it('lost lease/cancellation stops all artifact writes and does not mark failed', async () => {
    const db = new Db(':memory:'); const job = db.createResearchJob(taskType, 'DEMO', JSON.stringify(input), 'owner-a');
    const controller = new AbortController(); const deps = cloudStubs();
    deps.financeResearch.primary.generate = vi.fn(async () => { controller.abort(); return '{}'; });
    await runJob(job.id, { db, ...deps, abort: controller.signal });
    expect(db.listSections(job.id)).toEqual([]);
    expect(db.getReport(job.id)).toBeUndefined();
    expect(db.getJob(job.id)?.status).not.toBe('failed');
  });
  it('provider failure records a stable code and never an upstream token or raw source', async () => {
    const db = new Db(':memory:'); const job = db.createResearchJob(taskType, 'DEMO', JSON.stringify(input), 'owner-a'); const deps = cloudStubs();
    deps.financeResearch.primary.generate = vi.fn(async () => { throw new Error('secret-provider-credential'); });
    await runJob(job.id, { db, ...deps });
    expect(db.getJob(job.id)?.status).toBe('failed');
    expect(db.getJob(job.id)?.error).toContain('PROVIDER_FAILURE');
    expect(db.getJob(job.id)?.error).not.toContain('secret-provider-credential');
  });
  it('revalidates retained output semantics of the contract even after a forged outer hash is recomputed', async () => {
    const db = new Db(':memory:'); const job = db.createResearchJob(taskType, 'DEMO', JSON.stringify(input), 'owner-a');
    await runJob(job.id, { db, ...cloudStubs() });
    const result = parseFinanceArtifact(db.listSections(job.id)[0].draft_md, job).result;
    expect(validateResearchResult(result)).toEqual(result);
    const mutations = [
      (r: typeof result) => { r.coverage.factCount = 900; },
      (r: typeof result) => { r.facts[0].evidence[0].quote = 'Fabricated quote'; },
      (r: typeof result) => { r.calculations[0].value = 900; r.calculations[0].status = 'calculated'; },
      (r: typeof result) => { r.review.findings = []; },
      (r: typeof result) => { r.runtime.modelIndependence = 'different-configured-models'; },
      (r: typeof result) => { r.missingEvidence = []; },
      (r: typeof result) => { r.limitations = ['This report is complete.']; },
      (r: typeof result) => { r.review.sourceWarnings = ['Source authenticity is uncertain.']; r.sourceWarnings = []; },
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(result); mutate(copy);
      const { outputHash: _hash, ...body } = copy; copy.outputHash = hashValue(body);
      expect(() => validateResearchResult(copy)).toThrow();
    }
  });
});
