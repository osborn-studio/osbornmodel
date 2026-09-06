import {it,expect,vi,beforeEach,afterEach} from 'vitest';
const SKILLS=['research.company-update'] as const;
import {executeDemo} from '@/lib/finance-kernels/company-update/runtime';
import {memoryStore} from './store-fixture';
const mocks=vi.hoisted(()=>({auth:vi.fn(),own:vi.fn(),insert:vi.fn(),user:vi.fn()}));
vi.mock('@/lib/auth-server',()=>({assertEntitled:mocks.auth,requireUser:mocks.user,accessErrorResponse:(e:{status:number})=>e.status===403?Response.json({error:'denied'},{status:403}):null}));
vi.mock('@/lib/supabase/server',()=>({supabaseServer:async()=>({})}));
vi.mock('@/lib/supabase/admin',()=>({supabaseAdmin:()=>({rpc:async()=>({data:true,error:null}),from:()=>({insert:mocks.insert})})}));
vi.mock('@/lib/runs/history-store',()=>({SupabaseRunHistoryStore:class {getOwn=mocks.own}}));
import {POST} from '@/app/api/runs/[runId]/events/route';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const flags=['FINANCE_COMPANY_UPDATE_ENABLED'];
const common=['RUN_PERSISTENCE_ENABLED','RUN_HISTORY_ENABLED','RUN_REPLAY_ENABLED','FINANCE_TRIAL_EVENTS_ENABLED'];
beforeEach(()=>{vi.resetAllMocks();mocks.auth.mockResolvedValue({id:A});mocks.user.mockResolvedValue({id:A});mocks.insert.mockResolvedValue({error:null});for(const f of [...flags,...common])vi.stubEnv(f,'true');});afterEach(()=>vi.unstubAllEnvs());
it.each(SKILLS)('%s generic events reassert exact grant and flags before parsing',async skill=>{
 const memory=memoryStore(),run=await executeDemo({userId:A,idempotencyKey:'event-baseline',store:memory.store,getOwn:async(u,id)=>memory.details.get(id)??null}),d=memory.details.get(run.id)!;mocks.own.mockImplementation(async(u:string,id:string)=>memory.details.get(id)??null);
 const request=()=>new Request('https://portal.test/event',{method:'POST',body:JSON.stringify({kind:'export',format:'json'})});
 const params={params:Promise.resolve({runId:run.id})};
 let res=await POST(request(),params);expect(res.status).toBe(200);expect(await res.text()).toContain(run.id);expect(mocks.auth).toHaveBeenCalledWith('skill',skill);
 for(const f of [flags[SKILLS.indexOf(skill)],...common]){vi.stubEnv(f,'false');res=await POST(request(),params);expect(res.status).toBe(503);vi.stubEnv(f,'true');}
 mocks.auth.mockRejectedValue({status:403});const req=request(),reader=vi.spyOn(req.body!,'getReader');expect((await POST(req,params)).status).toBe(403);expect(reader).not.toHaveBeenCalled();
 mocks.auth.mockResolvedValue({id:A});mocks.user.mockResolvedValue({id:B});expect((await POST(request(),params)).status).toBe(404); // retained run validation rejects cross-owner before artifacts
 mocks.user.mockResolvedValue({id:A});mocks.insert.mockClear();d.resultDisplaySummary={tampered:1};expect((await POST(request(),params)).status).toBe(409);expect(mocks.insert).not.toHaveBeenCalled();
});
