import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import {A,skills,commonFlags,makeRun} from './fixtures';
import {sampleInput} from '@/lib/finance-kernels/trading-comps';
const mocks=vi.hoisted(()=>({auth:vi.fn(),rate:vi.fn(),history:vi.fn(),store:vi.fn(),events:vi.fn()}));
vi.mock('@/lib/auth-server',()=>({assertEntitled:mocks.auth,accessErrorResponse:(e:{status:number})=>[401,403].includes(e.status)?Response.json({error:'denied'},{status:e.status}):null}));
vi.mock('@/lib/runs/server',()=>({consumeRunRateLimit:mocks.rate,serverOwnerRunHistory:mocks.history,serverRunStore:mocks.store,serverTrialEventStore:mocks.events}));
import {GET as compsList,POST as compsPost} from '@/app/api/finance/trading-comps/route';
import {GET as pagerList} from '@/app/api/finance/company-onepager/route';
import {GET as forecastList} from '@/app/api/finance/three-statement/route';
beforeEach(()=>{
 vi.resetAllMocks();mocks.auth.mockResolvedValue({id:A});mocks.rate.mockResolvedValue(true);
 for(const f of [...skills.map(s=>s[1]),...commonFlags])vi.stubEnv(f,'true');
});
afterEach(()=>vi.unstubAllEnvs());
it('trading comps rejects nonfixture input labeled as sample before acquiring the run store',async()=>{
 const input=structuredClone(sampleInput);input.decimals=input.decimals===2?3:2;
 const req=new Request('https://portal.test/api/finance/trading-comps',{method:'POST',body:JSON.stringify({action:'run',mode:'sample',input,idempotencyKey:'closure-synthetic-label'})});
 expect((await compsPost(req)).status).toBe(422);expect(mocks.store).not.toHaveBeenCalled();expect(mocks.history).not.toHaveBeenCalled();
});
it.each([
 ['equity.trading-comps',compsList],
 ['research.company-onepager',pagerList],
 ['finance.three-statement-forecast',forecastList],
] as const)('%s dedicated history validates immutable summaries',async(skill,list)=>{
 const f=await makeRun(skill);
 mocks.history.mockResolvedValue({listOwn:async()=>[f.record],getOwn:async()=>f.record});
 const request=()=>new Request('https://portal.test/api/finance/history');
 expect((await list(request())).status).toBe(200);
 f.record.resultDisplaySummary={fabricated:999};
 expect((await list(request())).status).toBe(409);
});
import {GET as updateGet} from '@/app/api/finance/company-update/route';
it.each(['?live=true','?runId=a&runId=b','?runId=a&baselineRunId=b'])('update rejects ambiguous or unknown queries before history resolution: %s',async query=>{
 expect((await updateGet(new Request('https://portal.test/api/finance/company-update'+query))).status).toBe(422);
 expect(mocks.rate).toHaveBeenCalled();expect(mocks.history).not.toHaveBeenCalled();
 mocks.rate.mockResolvedValue(false);expect((await updateGet(new Request('https://portal.test/api/finance/company-update'+query))).status).toBe(429);
});
