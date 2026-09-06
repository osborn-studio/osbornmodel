import { it, expect, vi, beforeEach, afterEach, describe } from 'vitest';
import { A, B, skills, commonFlags, makeRun } from './fixtures';
const mocks = vi.hoisted(() => ({auth:vi.fn(), own:vi.fn(), insert:vi.fn(), user:vi.fn(), rate:vi.fn()}));
vi.mock('@/lib/auth-server', () => ({assertEntitled:mocks.auth, requireUser:mocks.user, accessErrorResponse:(e:{status:number}) => [401,403].includes(e.status) ? Response.json({error:'denied'},{status:e.status}) : null}));
vi.mock('@/lib/supabase/server', () => ({supabaseServer:async () => ({})}));
vi.mock('@/lib/supabase/admin', () => ({supabaseAdmin:() => ({rpc:mocks.rate, from:() => ({insert:mocks.insert})})}));
vi.mock('@/lib/runs/history-store', () => ({SupabaseRunHistoryStore:class {getOwn=mocks.own}}));
import { POST } from '@/app/api/runs/[runId]/events/route';
beforeEach(() => {
 vi.resetAllMocks(); mocks.auth.mockResolvedValue({id:A}); mocks.user.mockResolvedValue({id:A}); mocks.insert.mockResolvedValue({error:null}); mocks.rate.mockResolvedValue({data:true,error:null});
 for (const f of [...skills.map(s => s[1]), ...commonFlags]) vi.stubEnv(f,'true');
});
afterEach(() => vi.unstubAllEnvs());
async function setup(skill:typeof skills[number][0]) {
 const f = await makeRun(skill);
 mocks.own.mockImplementation(async (_owner:string,id:string) => f.memory.details.get(id) ?? null);
 const request = (body = JSON.stringify({kind:'export',format:'json'})) => new Request('https://portal.test/api/runs/'+f.id+'/events',{method:'POST',body});
 return {...f, request, post:(req=request()) => POST(req,{params:Promise.resolve({runId:f.id})})};
}
describe.each(skills)('%s event boundary', (skill,flag) => {
 it('exports through the real event composition using the exact grant', async () => {
  const f = await setup(skill); const response = await f.post();
  expect(response.status).toBe(200); expect(await response.text()).toContain(f.id); expect(mocks.auth).toHaveBeenCalledWith('skill',skill); expect(mocks.insert).toHaveBeenCalledOnce();
 });
 it('rejects permission revocation before body parsing', async () => {
  const f = await setup(skill); mocks.auth.mockRejectedValue({status:403}); const req=f.request('invalid'); const reader=vi.spyOn(req.body!,'getReader');
  expect((await f.post(req)).status).toBe(403); expect(reader).not.toHaveBeenCalled(); expect(mocks.insert).not.toHaveBeenCalled();
 });
 it('rejects absent per-skill flags before body parsing', async () => {
  const f = await setup(skill); vi.stubEnv(flag,undefined); const req=f.request('invalid'); const reader=vi.spyOn(req.body!,'getReader');
  expect((await f.post(req)).status).toBe(503); expect(reader).not.toHaveBeenCalled(); expect(mocks.insert).not.toHaveBeenCalled();
 });
 it('rejects foreign owners including administrators', async () => {
  const f = await setup(skill); mocks.user.mockResolvedValue({id:B,role:'admin'});
  expect((await f.post()).status).toBe(404); expect(mocks.insert).not.toHaveBeenCalled();
 });
 it.each(['result','summary','version','model','skill'] as const)('rejects tampered %s before export', async field => {
  const f = await setup(skill);
  if(field==='result') f.record.result={tampered:true} as unknown as typeof f.record.result;
  if(field==='summary') f.record.resultDisplaySummary={tampered:1};
  if(field==='version') f.record.modelVersion='9.9.9';
  if(field==='model') f.record.modelId='buffett';
  if(field==='skill') f.record.skillId='unrelated.skill';
  expect(field==='model'||field==='skill'?[404,409]:[409]).toContain((await f.post()).status);
  expect(mocks.insert).not.toHaveBeenCalled();
 });
 it('rate limits before resolving retained runs or parsing a body', async () => {
  const f=await setup(skill); mocks.rate.mockResolvedValue({data:false,error:null}); const req=f.request('invalid'); const reader=vi.spyOn(req.body!,'getReader');
  expect((await f.post(req)).status).toBe(429); expect(reader).not.toHaveBeenCalled(); expect(mocks.own).not.toHaveBeenCalled(); expect(mocks.insert).not.toHaveBeenCalled();
 });
});
