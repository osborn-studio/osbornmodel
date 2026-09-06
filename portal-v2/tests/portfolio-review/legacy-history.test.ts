import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {NextRequest} from 'next/server';
import {sampleInput} from '@/lib/finance-kernels/portfolio-review';
import {executeReview} from '@/lib/finance-kernels/portfolio-review/runtime';
import {memoryStore} from './store-fixture';
const mocks=vi.hoisted(()=>({user:vi.fn(),auth:vi.fn(),history:vi.fn(),rate:vi.fn()}));
vi.mock('@/lib/auth-server',()=>({requireUser:mocks.user,assertEntitled:mocks.auth,accessErrorResponse:(e:{status:number})=>[401,403].includes(e.status)?Response.json({error:'denied'},{status:e.status}):null}));
vi.mock('@/lib/runs/server',()=>({consumeRunRateLimit:mocks.rate,serverOwnerRunHistory:mocks.history,serverAdminRunHistory:mocks.history,serverRunStore:vi.fn()}));
import {GET as list} from '@/app/api/runs/route';
import {GET as detail} from '@/app/api/runs/[runId]/route';
import {POST as replay} from '@/app/api/runs/[runId]/replay/route';
const A='11111111-1111-4111-8111-111111111111';
let memory:ReturnType<typeof memoryStore>,id:string;
beforeEach(async()=>{
 vi.resetAllMocks();for(const f of ['FINANCE_TRANSACTION_COMPS_ENABLED','RUN_PERSISTENCE_ENABLED','RUN_HISTORY_ENABLED','RUN_REPLAY_ENABLED','FINANCE_TRIAL_EVENTS_ENABLED'])vi.stubEnv(f,'true');
 mocks.user.mockResolvedValue({id:A,role:'member'});mocks.auth.mockResolvedValue({id:A});mocks.rate.mockResolvedValue(true);
 memory=memoryStore();id=(await executeReview({userId:A,skill:'equity.transaction-comps',input:sampleInput,mode:'sample',idempotencyKey:'legacy-test',store:memory.store})).id;
 mocks.history.mockResolvedValue({getOwn:async()=>memory.details.get(id),listOwn:async()=>[...memory.details.values()]});
});
afterEach(()=>vi.unstubAllEnvs());
it('legacy detail/list enforce exact F4 grants and no stale summary bypass',async()=>{
 const params={params:Promise.resolve({runId:id})};
 expect((await detail(new NextRequest('https://portal.test/api/runs/'+id),params)).status).toBe(200);expect(mocks.auth).toHaveBeenCalledWith('skill','equity.transaction-comps');
 mocks.auth.mockRejectedValue({status:403});expect((await detail(new NextRequest('https://portal.test/api/runs/'+id),params)).status).toBe(403);expect((await(await list(new NextRequest('https://portal.test/api/runs'))).json()).items).toEqual([]);
 mocks.auth.mockResolvedValue({id:A});memory.details.get(id)!.resultDisplaySummary={facts:999};expect((await detail(new NextRequest('https://portal.test/api/runs/'+id),params)).status).toBe(409);expect((await list(new NextRequest('https://portal.test/api/runs'))).status).toBe(409);
});
it('legacy replay does not invoke a model entitlement or unbounded parser for F4',async()=>{
 const params={params:Promise.resolve({runId:id})},req=new NextRequest('https://portal.test/api/runs/'+id+'/replay',{method:'POST',body:'invalid'});const json=vi.spyOn(req,'json');
 expect((await replay(req,params)).status).toBe(409);expect(json).not.toHaveBeenCalled();expect(mocks.auth).toHaveBeenCalledWith('skill','equity.transaction-comps');expect(mocks.auth).not.toHaveBeenCalledWith('model','equity-transaction-comps');
 vi.stubEnv('FINANCE_TRANSACTION_COMPS_ENABLED','false');expect((await replay(req,params)).status).toBe(503);
});
