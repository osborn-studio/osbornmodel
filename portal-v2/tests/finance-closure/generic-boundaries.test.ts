import { it, expect, vi, beforeEach, afterEach, describe } from 'vitest';
import { NextRequest } from 'next/server';
import { A, B, skills, commonFlags, makeRun } from './fixtures';
const mocks = vi.hoisted(() => ({user: vi.fn(), auth: vi.fn(), history: vi.fn(), admin: vi.fn(), rate: vi.fn(), store: vi.fn()}));
vi.mock('@/lib/auth-server', () => ({requireUser: mocks.user, assertEntitled: mocks.auth, accessErrorResponse: (e: {status: number}) => [401,403].includes(e.status) ? Response.json({error: 'denied'}, {status: e.status}) : null}));
vi.mock('@/lib/runs/server', () => ({consumeRunRateLimit: mocks.rate, serverOwnerRunHistory: mocks.history, serverAdminRunHistory: mocks.admin, serverRunStore: mocks.store}));
import { GET as list } from '@/app/api/runs/route';
import { GET as detail } from '@/app/api/runs/[runId]/route';
import { POST as replay } from '@/app/api/runs/[runId]/replay/route';
beforeEach(() => {
 vi.resetAllMocks();
 for (const f of [...skills.map(s => s[1]), ...commonFlags]) vi.stubEnv(f, 'true');
 mocks.user.mockResolvedValue({id: A, role: 'member'}); mocks.auth.mockResolvedValue({id: A}); mocks.rate.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());
function requests(id: string) {
 const params = {params: Promise.resolve({runId: id})};
 return {
  list: () => list(new NextRequest('https://portal.test/api/runs?purposeCode=reproducibility_audit')),
  detail: () => detail(new NextRequest('https://portal.test/api/runs/'+id+'?purposeCode=reproducibility_audit'), params),
  replay: (req = new NextRequest('https://portal.test/api/runs/'+id+'/replay', {method:'POST', body:'invalid'})) => replay(req, params),
 };
}
async function setup(skill: typeof skills[number][0]) {
 const fixture = await makeRun(skill);
 const history = {getOwn: async (_owner: string, id: string) => fixture.memory.details.get(id) ?? null, listOwn: async () => [fixture.record], getAdmin: async () => fixture.record, listAdmin: async () => [fixture.record]};
 mocks.history.mockResolvedValue(history); mocks.admin.mockReturnValue(history);
 return {...fixture, requests: requests(fixture.id)};
}
describe.each(skills)('%s generic finance boundary', (skill, flag) => {
 it('accepts the finance model history filter with exact skill authorization', async () => {
  const f = await setup(skill);
  const response = await list(new NextRequest('https://portal.test/api/runs?modelId='+f.record.modelId));
  expect(response.status).toBe(200);
  expect((await response.json()).items.map((item: {id:string}) => item.id)).toEqual([f.id]);
  expect(mocks.auth).toHaveBeenCalledWith('skill',skill);
 });
 it('reasserts exact skill permission and rejects revocation', async () => {
  const f = await setup(skill);
  expect((await f.requests.detail()).status).toBe(200);
  expect(mocks.auth).toHaveBeenCalledWith('skill', skill);
  mocks.auth.mockRejectedValue({status:403});
  expect((await f.requests.detail()).status).toBe(403);
  expect((await f.requests.replay()).status).toBe(403);
  expect((await (await f.requests.list()).json()).items).toEqual([]);
 });
 it('fails closed when its own flag is absent', async () => {
  const f = await setup(skill); vi.stubEnv(flag, undefined);
  expect((await f.requests.detail()).status).toBe(503);
  expect((await f.requests.replay()).status).toBe(503);
  expect((await (await f.requests.list()).json()).items).toEqual([]);
 });
 it('keeps finance records owner-only even for administrators', async () => {
  const f = await setup(skill); mocks.user.mockResolvedValue({id:B, role:'admin'});
  expect((await f.requests.detail()).status).toBe(404);
  expect((await f.requests.replay()).status).toBe(404);
  expect((await (await f.requests.list()).json()).items).toEqual([]);
 });
 it.each(['result', 'summary', 'version', 'model', 'skill'] as const)('rejects tampered %s', async field => {
  const f = await setup(skill);
  if (field === 'result') f.record.result = {tampered:true} as unknown as typeof f.record.result;
  if (field === 'summary') f.record.resultDisplaySummary = {tampered:1};
  if (field === 'version') f.record.modelVersion = '9.9.9';
  if (field === 'model') f.record.modelId = 'buffett';
  if (field === 'skill') f.record.skillId = 'unrelated.skill';
  const rejected = field === 'model' || field === 'skill' ? [404, 409] : [409];
  expect(rejected).toContain((await f.requests.detail()).status);
  expect(rejected).toContain((await f.requests.list()).status);
  expect(rejected).toContain((await f.requests.replay()).status);
 });
 it('rejects an unpublished or blocked retained release', async () => {
  const f = await setup(skill);
  for (const status of ['draft','blocked'] as const) {
   f.record.versionStatus=status;
   expect((await f.requests.detail()).status).toBe(409);
   expect((await f.requests.replay()).status).toBe(409);
  }
 });
 it('routes replay away from generic model execution before body parsing', async () => {
  const f = await setup(skill);
  const req = new NextRequest('https://portal.test/api/runs/'+f.id+'/replay', {method:'POST', body:'invalid'});
  const json = vi.spyOn(req, 'json'); const reader = vi.spyOn(req.body!, 'getReader');
  expect((await f.requests.replay(req)).status).toBe(409);
  expect(json).not.toHaveBeenCalled(); expect(reader).not.toHaveBeenCalled(); expect(mocks.store).not.toHaveBeenCalled();
  expect(mocks.auth).toHaveBeenCalledWith('skill',skill);
  expect(mocks.auth.mock.calls.every(([kind]) => kind === 'skill')).toBe(true);
 });
 it('rate limits before history resolution or replay parsing', async () => {
  const f = await setup(skill); mocks.rate.mockResolvedValue(false); mocks.history.mockClear(); mocks.admin.mockClear();
  expect((await f.requests.detail()).status).toBe(429); expect((await f.requests.list()).status).toBe(429); expect((await f.requests.replay()).status).toBe(429);
  expect(mocks.history).not.toHaveBeenCalled(); expect(mocks.admin).not.toHaveBeenCalled(); expect(mocks.store).not.toHaveBeenCalled();
 });
});

describe.each(skills.slice(0,3))('%s frozen kernel host integrity', skill => {
 it.each(['trial-mode','trial-data','forged-result-hash','config','config-hash','sources','provenance-hash','version-tuple','input-digest','request-hash','artifact-hash','snapshot-hash','execution-hash','forged-config-hash','forged-provenance-hash'] as const)('rejects %s on list, detail and replay', async field => {
  const f = await setup(skill);
  const trial = f.record.runtimeManifest.financeTrial as import('@/lib/playground/trial-contract').TrialRun;
  const {canonicalDigest} = await import('@/lib/engine/digest');
  const wrongHash = '0'.repeat(64);
  if(field==='trial-mode') trial.mode='upload';
  if(field==='trial-data') trial.data.currency=trial.data.currency==='USD'?'CNY':'USD';
  if(field==='forged-result-hash') {
   f.record.result={...f.record.result!, warnings:['fabricated retained result']};
   f.record.hashes.output=await canonicalDigest(f.record.result);
  }
  if(field==='config'||field==='forged-config-hash') {
   f.record.effectiveConfig={...f.record.effectiveConfig, fabricated:true};
   if(field==='forged-config-hash') f.record.hashes.config=await canonicalDigest(f.record.effectiveConfig);
  }
  if(field==='config-hash') f.record.hashes.config=wrongHash;
  if(field==='sources'||field==='forged-provenance-hash') {
   f.record.sourceReferences=[{id:'fabricated',title:'Fabricated source'}];
   if(field==='forged-provenance-hash') f.record.hashes.provenance=await canonicalDigest(f.record.sourceReferences);
  }
  if(field==='provenance-hash') f.record.hashes.provenance=wrongHash;
  if(field==='version-tuple') f.record.versionTuple={...f.record.versionTuple, engineVersion:'9.9.9'};
  if(field==='input-digest') trial.inputDigest=wrongHash;
  if(field==='request-hash') f.record.hashes.request=wrongHash;
  if(field==='artifact-hash') f.record.engineArtifactDigest=wrongHash;
  if(field==='snapshot-hash') f.record.hashes.snapshots=wrongHash;
  if(field==='execution-hash') f.record.hashes.executionManifest=wrongHash;
  expect((await f.requests.detail()).status).toBe(409);
  expect((await f.requests.list()).status).toBe(409);
  expect((await f.requests.replay()).status).toBe(409);
 });
});
