import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {SKILLS,sampleInput} from '@/lib/finance-kernels/portfolio-review';
import {executeReview} from '@/lib/finance-kernels/portfolio-review/runtime';
import {memoryStore} from './store-fixture';
const mocks=vi.hoisted(()=>({auth:vi.fn(),own:vi.fn(),insert:vi.fn(),user:vi.fn()}));
vi.mock('@/lib/auth-server',()=>({assertEntitled:mocks.auth,requireUser:mocks.user,accessErrorResponse:(e:{status:number})=>e.status===403?Response.json({error:'denied'},{status:403}):null}));
vi.mock('@/lib/supabase/server',()=>({supabaseServer:async()=>({})}));
vi.mock('@/lib/supabase/admin',()=>({supabaseAdmin:()=>({rpc:async()=>({data:true,error:null}),from:()=>({insert:mocks.insert})})}));
vi.mock('@/lib/runs/history-store',()=>({SupabaseRunHistoryStore:class {getOwn=mocks.own}}));
import {serverTrialEventStore} from '@/lib/runs/server';
import {POST} from '@/app/api/runs/[runId]/events/route';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const flags=['FINANCE_TRANSACTION_COMPS_ENABLED','FINANCE_PORTFOLIO_DIAGNOSIS_ENABLED','FINANCE_INVESTMENT_REVIEW_ENABLED'];
const common=['RUN_PERSISTENCE_ENABLED','RUN_HISTORY_ENABLED','RUN_REPLAY_ENABLED','FINANCE_TRIAL_EVENTS_ENABLED'];
beforeEach(()=>{vi.resetAllMocks();mocks.auth.mockResolvedValue({id:A});mocks.user.mockResolvedValue({id:A});mocks.insert.mockResolvedValue({error:null});for(const f of [...flags,...common])vi.stubEnv(f,'true');});afterEach(()=>vi.unstubAllEnvs());
it.each(SKILLS)('%s generic events reassert exact grant and flags before parsing',async skill=>{
 const memory=memoryStore(),run=await executeReview({userId:A,skill,input:sampleInput,mode:'sample',idempotencyKey:'event-baseline',store:memory.store}),d=memory.details.get(run.id)!;mocks.own.mockResolvedValue(d);
 const request=()=>new Request('https://portal.test/event',{method:'POST',body:JSON.stringify({kind:'export',format:'csv'})});
 const params={params:Promise.resolve({runId:run.id})};
 let res=await POST(request(),params);expect(res.status).toBe(200);expect(await res.text()).toContain(run.id);expect(mocks.auth).toHaveBeenCalledWith('skill',skill);
 for(const f of [flags[SKILLS.indexOf(skill)],...common]){vi.stubEnv(f,'false');res=await POST(request(),params);expect(res.status).toBe(503);vi.stubEnv(f,'true');}
 mocks.auth.mockRejectedValue({status:403});const req=request(),reader=vi.spyOn(req.body!,'getReader');expect((await POST(req,params)).status).toBe(403);expect(reader).not.toHaveBeenCalled();
 mocks.auth.mockResolvedValue({id:A});mocks.user.mockResolvedValue({id:B});expect((await POST(request(),params)).status).toBe(404); // retained run validation rejects cross-owner before artifacts
 mocks.user.mockResolvedValue({id:A});mocks.insert.mockClear();d.resultDisplaySummary={tampered:1};expect((await POST(request(),params)).status).toBe(409);expect(mocks.insert).not.toHaveBeenCalled();
});
it('generic event stream uses byte limits and no event on oversized multibyte bodies',async()=>{
 const memory=memoryStore(),r=await executeReview({userId:A,skill:SKILLS[0],input:sampleInput,mode:'sample',idempotencyKey:'event-bounds',store:memory.store});mocks.own.mockResolvedValue(memory.details.get(r.id));
 const req=new Request('https://portal.test/event',{method:'POST',body:'漢'.repeat(3000)});expect((await POST(req,{params:Promise.resolve({runId:r.id})})).status).toBe(413);expect(mocks.insert).not.toHaveBeenCalled();
});
it('server event store uses model identity to reject a tampered skill binding',async()=>{
 const memory=memoryStore(),r=await executeReview({userId:A,skill:SKILLS[0],input:sampleInput,mode:'sample',idempotencyKey:'event-bind',store:memory.store}),d=memory.details.get(r.id)!;d.skillId='research.company-update';mocks.own.mockResolvedValue(d);
 await expect((await serverTrialEventStore()).getOwn(A,r.id)).rejects.toMatchObject({status:404});expect(mocks.auth).toHaveBeenCalledWith('skill',SKILLS[0]);
});
