import { describe, expect, it, vi } from 'vitest';
import { researchGet, researchPost, type ResearchApiDeps } from '@/lib/finance-lab-v2/research-api';
const skillId = 'research.company-deep-report';
const jobId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const request = (body?: unknown, query = '') => new Request(`https://osbornmodel.com/api/finance/lab/research?skillId=${skillId}${query}`, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) });
function deps(): ResearchApiDeps {
  return {
    authorize: vi.fn(async () => ({ id: userId })), enabled: () => true,
    limit: vi.fn(async () => true),
    proxy: vi.fn(async (path: string) => path.endsWith('/finance-artifact') ? Response.json({ jobId, skillId, status: 'done' }) : path === `/jobs/${jobId}` ? Response.json({ id: jobId, taskType: `finance-lab:${skillId}`, status: 'done' }) : Response.json({ jobs: [], jobId }, { status: path === '/jobs' ? 201 : 200 })),
    retain: vi.fn(async () => ({ runId: jobId })),
    get: vi.fn(async () => ({ runId: jobId, input: { skillId, packet: {}, mode: 'user' } })),
    list: vi.fn(async () => ({ runs: [] })),
    event: vi.fn(async () => ({ eventId: jobId, artifact: '<!doctype html><p>retained</p>', contentType: 'text/html; charset=utf-8' })),
  };
}
describe('Finance Lab research boundary', () => {
  it('rejects cross-origin writes before accessing credentials or backend', async () => {
    const d = deps();
    const r = new Request(`https://osbornmodel.com/api/finance/lab/research?skillId=${skillId}`, { method: 'POST', headers: { origin: 'https://attacker.invalid' }, body: '{}' });
    expect((await researchPost(r, d)).status).toBe(403);
    expect(d.authorize).not.toHaveBeenCalled(); expect(d.proxy).not.toHaveBeenCalled();
  });
  it('fails unknown IDs, disabled runtime and denied permission before any backend call', async () => {
    const d = deps();
    expect((await researchGet(new Request('https://x/?skillId=arbitrary'), d)).status).toBe(422);
    d.enabled = () => false;
    expect((await researchGet(request(), d)).status).toBe(503);
    expect(d.proxy).not.toHaveBeenCalled();
    d.authorize = vi.fn(async () => { throw Object.assign(new Error('denied'), { status: 403 }); });
    expect((await researchGet(request(), d)).status).toBe(403);
  });
  it('rejects duplicate query and oversized/chunked bodies, without relying on Content-Length', async () => {
    const d = deps();
    expect((await researchGet(request(undefined, `&skillId=${skillId}`), d)).status).toBe(422);
    const r = new Request(`https://x/?skillId=${skillId}`, { method: 'POST', body: JSON.stringify({ action: 'run', packet: 'x'.repeat(510_000) }) });
    expect((await researchPost(r, d)).status).toBe(413);
    expect(d.proxy).not.toHaveBeenCalled();
  });
  it('submits only allowlisted task type with owner-scoped headers, unchanged evidence and stable idempotency', async () => {
    const d = deps();
    const packet = { entity: 'Synthetic', asOf: '2026-09-01', currency: 'USD', question: 'Test', documents: [{ id: 'source-1', locator: 'page 1', date: '2026-09-01', text: 'Revenue 100.' }] };
    const r = await researchPost(request({ action: 'run', packet, mode: 'sample_derived', derivedFromSampleId: 'sample-1', idempotencyKey: 'stable-key-123' }), d);
    expect(r.status).toBe(201);
    expect(d.proxy).toHaveBeenCalledWith('/jobs', expect.objectContaining({ method: 'POST', headers: { 'x-osborn-actor-id': userId, 'x-osborn-actor-role': 'user', 'x-osborn-finance-skill': skillId }, body: JSON.stringify({ taskType: `finance-lab:${skillId}`, input: { skillId, packet, mode: 'sample_derived', derivedFromSampleId: 'sample-1' }, idempotencyKey: 'stable-key-123' }) }));
  });
  it('checks task identity before status, retention and cancel; an ID for another skill is not usable', async () => {
    const d = deps(); d.proxy = vi.fn(async () => Response.json({ id: jobId, taskType: 'finance-lab:research.macro-report', status: 'done' }));
    expect((await researchGet(request(undefined, `&jobId=${jobId}`), d)).status).toBe(404);
    expect((await researchPost(request({ action: 'retain', jobId }), d)).status).toBe(404);
    expect((await researchPost(request({ action: 'cancel', jobId }), d)).status).toBe(404);
    expect(d.retain).not.toHaveBeenCalled();
  });
  it('retains only a completed owner job and never accepts an artifact from the browser', async () => {
    const d = deps();
    expect((await researchPost(request({ action: 'retain', jobId, artifact: { malicious: true } }), d)).status).toBe(422);
    expect((await researchPost(request({ action: 'retain', jobId }), d)).status).toBe(201);
    expect(d.retain).toHaveBeenCalledWith(userId, skillId, { jobId, skillId, status: 'done' });
  });
  it('saved run reads and immutable export/feedback are scoped by actor plus exact skill', async () => {
    const d = deps();
    expect((await researchGet(request(undefined, `&runId=${jobId}`), d)).status).toBe(200);
    expect(d.get).toHaveBeenCalledWith(userId, skillId, jobId);
    const r = await researchPost(request({ action: 'export', runId: jobId, format: 'html' }), d);
    expect(r.headers.get('content-security-policy')).toContain('sandbox');
    expect(r.headers.get('content-disposition')).toContain(jobId);
    expect(d.event).toHaveBeenCalledWith(userId, skillId, jobId, { kind: 'export', format: 'html' });
  });
  it('does not label model re-analysis as a deterministic successful replay', async () => {
    const d = deps();
    const r = await researchPost(request({ action: 'reanalyze', runId: jobId, idempotencyKey: 'reanalysis-1' }), d);
    expect(r.status).toBe(201);
    const sent = JSON.parse((d.proxy as ReturnType<typeof vi.fn>).mock.calls.at(-1)![1].body);
    expect(sent.input).toEqual({ skillId, packet: {}, mode: 'user' });
    expect(sent).not.toHaveProperty('replayResult');
  });
  it('returns non-sensitive failure messages and enforces shared limits before work', async () => {
    const d = deps(); d.limit = async () => false;
    expect((await researchPost(request({ action: 'retain', jobId }), d)).status).toBe(429);
    expect(d.proxy).not.toHaveBeenCalled();
    d.limit = async () => true; d.list = async () => { throw Error('postgres://SECRET'); };
    const r = await researchGet(request(), d);
    expect(r.status).toBe(503); expect(await r.text()).not.toContain('SECRET');
  });
});
