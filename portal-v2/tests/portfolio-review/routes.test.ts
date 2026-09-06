import {asUpload} from '@/lib/finance-kernels/portfolio-review/csv';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {sampleInput,SKILLS,modelId} from '@/lib/finance-kernels/portfolio-review';
import {portfolioReviewEnabled,financeRuntimeState} from '@/lib/playground/finance-flags';
import {memoryStore} from './store-fixture';
const mocks=vi.hoisted(()=>({auth:vi.fn(),rate:vi.fn(),history:vi.fn(),store:vi.fn(),events:vi.fn()}));
vi.mock('@/lib/auth-server',()=>({assertEntitled:mocks.auth,accessErrorResponse:(e:{status:number})=>[401,403].includes(e.status)?Response.json({error:'Access denied'},{status:e.status}):null}));
vi.mock('@/lib/runs/server',()=>({consumeRunRateLimit:mocks.rate,serverOwnerRunHistory:mocks.history,serverRunStore:mocks.store,serverTrialEventStore:mocks.events}));
import * as search from '@/app/api/finance/transaction-comps/route';
import * as earnings from '@/app/api/finance/portfolio-diagnosis/route';
import * as operating from '@/app/api/finance/investment-review/route';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const ownFlags=['FINANCE_TRANSACTION_COMPS_ENABLED','FINANCE_PORTFOLIO_DIAGNOSIS_ENABLED','FINANCE_INVESTMENT_REVIEW_ENABLED'];
const common=['RUN_PERSISTENCE_ENABLED','RUN_HISTORY_ENABLED','RUN_REPLAY_ENABLED','FINANCE_TRIAL_EVENTS_ENABLED'];
const request=(body:unknown)=>new Request('https://portal.test/api',{method:'POST',body:JSON.stringify(body)});
let memory:ReturnType<typeof memoryStore>,append:ReturnType<typeof vi.fn>;
beforeEach(()=>{
 vi.resetAllMocks();for(const flag of [...common,...ownFlags])vi.stubEnv(flag,'true');mocks.auth.mockResolvedValue({id:A});mocks.rate.mockResolvedValue(true);
 memory=memoryStore();mocks.store.mockReturnValue(memory.store);append=vi.fn();
 const getOwn=async(user:string,id:string)=>{const r=memory.details.get(id);return r?.userId===user?r:null;};
 mocks.history.mockResolvedValue({getOwn,listOwn:async()=>[...memory.details.values()]});mocks.events.mockResolvedValue({getOwn,append});
});
afterEach(()=>vi.unstubAllEnvs());
for(const [i,route] of [search,earnings,operating].entries())describe(SKILLS[i],()=>{
 const skill=SKILLS[i],{GET,POST}=route;
 it.each([401,403])('auth %s rejects before parsing or storage',async status=>{mocks.auth.mockRejectedValue({status});expect((await POST(request({}))).status).toBe(status);expect(mocks.rate).not.toHaveBeenCalled();expect(mocks.store).not.toHaveBeenCalled();});
 it('exact skill gate and each F0 gate fail closed; other capability flags are independent',async()=>{
  expect(portfolioReviewEnabled(skill,{})).toBe(false);
  for(const flag of [ownFlags[i],...common]){vi.stubEnv(flag,'false');expect((await GET(new Request('https://portal.test/api?sample=true'))).status).toBe(503);for(const action of ['sample','run','replay','export','feedback'])expect((await POST(request({action}))).status).toBe(503);vi.stubEnv(flag,'true');}
  for(const flag of ownFlags.filter((_,j)=>j!==i))vi.stubEnv(flag,'false');
  expect((await GET(new Request('https://portal.test/api?sample=true'))).status).toBe(200);expect(mocks.auth).toHaveBeenLastCalledWith('skill',skill);
  expect(financeRuntimeState(skill)).toEqual({state:'available',modes:['sample','upload'],live:false});
 });
 it('rate limit precedes parsing and fails closed on counter outage',async()=>{
  const req=request({});const reader=vi.spyOn(req.body!,'getReader');mocks.rate.mockResolvedValue(false);expect((await POST(req)).status).toBe(429);expect(reader).not.toHaveBeenCalled();mocks.rate.mockRejectedValue(Error('counter unavailable'));expect((await POST(request({}))).status).toBe(503);
 });
 it('64 KiB streaming boundary, declared length, malformed UTF-8 and strict unknown input',async()=>{
  const body=JSON.stringify({action:'sample',idempotencyKey:'byte-boundary'});
  for(const size of [65536,65537])expect((await POST(new Request('https://portal.test/api',{method:'POST',body:body+' '.repeat(size-body.length)}))).status).toBe(size===65536?201:413);
  expect((await POST(new Request('https://portal.test/api',{method:'POST',body,headers:{'content-length':'65537'}}))).status).toBe(413);
  expect((await POST(new Request('https://portal.test/api',{method:'POST',body:new Uint8Array([255])}))).status).toBe(400);
  for(const value of [{action:'sample',idempotencyKey:'sample-key',userId:B},{action:'run',mode:'live',input:sampleInput,idempotencyKey:'sample-key'},{action:'run',mode:'upload',input:{...sampleInput,portfolio:{...sampleInput.portfolio,positions:Array(65).fill(sampleInput.portfolio.positions[0])}},idempotencyKey:'sample-key'},{action:'export',runId:A,format:'xlsx'}])expect((await POST(request(value))).status).toBe(422);
  expect((await GET(new Request('https://portal.test/api?unknown=true'))).status).toBe(422);
 });
 it('sample/upload/list/refresh/replay/export/feedback bind owner and exact model; revocation blocks all',async()=>{
  const response=await POST(request({action:'sample',idempotencyKey:'http-sample'}));expect(response.status).toBe(201);const saved=await response.json();
  expect(memory.records[0].modelId).toBe(modelId(skill));expect(saved.trial.skillId).toBe(skill);expect(saved.output.coverage).toBe('synthetic');
  expect(await(await GET(new Request('https://portal.test/api?runId='+saved.runId))).json()).toEqual(saved);
  expect((await(await GET(new Request('https://portal.test/api'))).json()).runs).toHaveLength(1);
  const input=asUpload(sampleInput);input.portfolio.positions[0].shares=20;
  const uploaded=await POST(request({action:'run',mode:'upload',input,idempotencyKey:'http-upload'}));expect(uploaded.status).toBe(201);expect((await uploaded.json()).trial.mode).toBe('upload');
  const replay=await POST(request({action:'replay',runId:saved.runId,idempotencyKey:'http-replay'}));expect(replay.status).toBe(201);expect((await replay.json()).replayResult).toBe('identical');
  for(const format of ['html','json','csv']){const res=await POST(request({action:'export',runId:saved.runId,format}));expect(res.status).toBe(200);expect(res.headers.get('content-security-policy')).toContain('sandbox');expect(await res.text()).toContain(format==='html'?'Synthetic workbook':saved.runId);}
  expect((await POST(request({action:'feedback',runId:saved.runId,rating:'helpful',comment:'Source locator useful'}))).status).toBe(200);expect(append).toHaveBeenCalledTimes(4);expect(append.mock.calls[3][0]).toMatchObject({runId:saved.runId,actorId:A,payload:{comment:'Source locator useful'}});
  mocks.auth.mockResolvedValue({id:B});expect((await(await GET(new Request('https://portal.test/api'))).json()).runs).toEqual([]);
  for(const action of ['replay','export','feedback'])expect((await POST(request({action,runId:saved.runId,...(action==='replay'?{idempotencyKey:'cross-owner'}:action==='export'?{format:'json'}:{rating:'helpful'})}))).status).toBe(404);
  mocks.auth.mockRejectedValue({status:403});expect((await GET(new Request('https://portal.test/api?runId='+saved.runId))).status).toBe(403);for(const action of ['replay','export','feedback'])expect((await POST(request({action}))).status).toBe(403);
 });
 it('idempotency conflict and committed response-loss recovery retain baseline',async()=>{
  const record=memory.store.record;memory.store.record=async input=>{await record(input);throw Error('lost response');};
  const body={action:'sample',idempotencyKey:'lost-response'};const first=await(await POST(request(body))).json();expect(first.runId).toBeTruthy();expect((await(await POST(request(body))).json()).runId).toBe(first.runId);expect(memory.records).toHaveLength(1);
  expect((await POST(request({action:'run',mode:'upload',input:asUpload(sampleInput),idempotencyKey:'lost-response'}))).status).toBe(409);
 });
 it('persistence/event failures do not deliver artifacts or success evidence',async()=>{
  const saved=await(await POST(request({action:'sample',idempotencyKey:'saved-first'}))).json();append.mockRejectedValue(Error('event down'));
  for(const format of ['json','html','csv']){const res=await POST(request({action:'export',runId:saved.runId,format}));expect(res.status).toBe(503);expect(res.headers.has('content-disposition')).toBe(false);}
  expect((await POST(request({action:'feedback',runId:saved.runId,rating:'helpful'}))).status).toBe(503);
  memory.store.record=vi.fn().mockRejectedValue(Error('db down'));expect((await POST(request({action:'sample',idempotencyKey:'saved-second'}))).status).toBe(503);
 });
 it('tampered summary blocks list, detail, replay, export and feedback without event',async()=>{
  const saved=await(await POST(request({action:'sample',idempotencyKey:'saved-first'}))).json();memory.details.get(saved.runId)!.resultDisplaySummary={facts:999};
  for(const query of ['', '?runId='+saved.runId])expect((await GET(new Request('https://portal.test/api'+query))).status).toBe(409);
  for(const body of [{action:'replay',idempotencyKey:'replay-bad'},{action:'export',format:'html'},{action:'export',format:'json'},{action:'feedback',rating:'helpful'}])expect((await POST(request({...body,runId:saved.runId}))).status).toBe(409);
  expect(append).not.toHaveBeenCalled();expect(memory.records).toHaveLength(1);
 });
});
