import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import React from 'react';
import {memoryStore} from './store-fixture';
import {companyUpdateEnabled,financeRuntimeState} from '@/lib/playground/finance-flags';
import {FinanceNavigation} from '@/components/FinanceNavigation';
import {financeCapabilityRoute} from '@/lib/playground/finance-registry';
const mocks=vi.hoisted(()=>({auth:vi.fn(),rate:vi.fn(),history:vi.fn(),store:vi.fn(),events:vi.fn()}));
vi.mock('@/lib/auth-server',()=>({assertEntitled:mocks.auth,accessErrorResponse:(e:{status?:number})=>[401,403].includes(e.status!)?Response.json({error:'Denied'},{status:e.status}):null}));
vi.mock('@/lib/runs/server',()=>({consumeRunRateLimit:mocks.rate,serverOwnerRunHistory:mocks.history,serverRunStore:mocks.store,serverTrialEventStore:mocks.events}));
import {GET,POST} from '@/app/api/finance/company-update/route';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const flags=['FINANCE_COMPANY_UPDATE_ENABLED','RUN_PERSISTENCE_ENABLED','RUN_HISTORY_ENABLED','RUN_REPLAY_ENABLED','FINANCE_TRIAL_EVENTS_ENABLED'];
const req=(body:unknown)=>new Request('https://portal.test/api',{method:'POST',body:JSON.stringify(body)});
beforeEach(()=>{vi.resetAllMocks();for(const f of [...flags,'FINANCE_COMPANY_ONEPAGER_ENABLED'])vi.stubEnv(f,'true');mocks.auth.mockResolvedValue({id:A});mocks.rate.mockResolvedValue(true);});
afterEach(()=>vi.unstubAllEnvs());
function setup(){const m=memoryStore();const getOwn=async(u:string,id:string)=>{const r=m.details.get(id);return r?.userId===u?r:null;};const append=vi.fn();mocks.store.mockReturnValue(m.store);mocks.history.mockResolvedValue({getOwn,listOwn:async()=>[...m.details.values()]});mocks.events.mockResolvedValue({getOwn,append});return {...m,append};}
it.each([401,403])('authentication %s precedes rate/body/baseline',async status=>{mocks.auth.mockRejectedValue({status});expect((await POST(req({}))).status).toBe(status);expect(mocks.rate).not.toHaveBeenCalled();expect(mocks.history).not.toHaveBeenCalled();});
it('every flag fails closed and rate limiting precedes body access',async()=>{
 for(const f of flags){vi.stubEnv(f,'false');expect(companyUpdateEnabled()).toBe(false);expect((await POST(req({action:'sample'}))).status).toBe(503);expect((await GET(new Request('https://portal.test/api'))).status).toBe(503);vi.stubEnv(f,'true');}
 mocks.rate.mockResolvedValue(false);const request=req({});const reader=vi.spyOn(request.body!,'getReader');expect((await POST(request)).status).toBe(429);expect(reader).not.toHaveBeenCalled();expect(mocks.history).not.toHaveBeenCalled();
 expect(mocks.auth).toHaveBeenCalledWith('skill','research.company-update');
});
it('bounds bytes and rejects malformed/unknown/unsafe input without baseline reads',async()=>{
 setup();expect((await POST(new Request('https://portal.test',{method:'POST',body:'x'.repeat(65537)}))).status).toBe(413);
 expect((await POST(new Request('https://portal.test',{method:'POST',body:'{'}))).status).toBe(400);
 for(const body of [{action:'sample',idempotencyKey:'sample-key',owner:A},{action:'run',input:{baselineRunId:A,current:{},baseline:{}}},{action:'export',runId:A,format:'csv'},{action:'feedback',runId:A,rating:'helpful',comment:'bad\u0000'}])expect((await POST(req(body))).status).toBe(422);
 expect(mocks.history).not.toHaveBeenCalled();
});
it('sample/upload/preview/history/replay/exports/feedback and permission revocation',async()=>{
 const m=setup();const res=await POST(req({action:'sample',idempotencyKey:'sample-http'}));expect(res.status,await res.clone().text()).toBe(201);const s=await res.json();expect(m.records).toHaveLength(2);expect(s.trial.mode).toBe('sample');
 const baseline=await (await GET(new Request('https://portal.test?baselineRunId='+s.input.baselineRunId))).json();expect(baseline.snapshotDigest).toBe(s.input.baseline.snapshotDigest);
 const input={baselineRunId:s.input.baselineRunId,current:structuredClone(s.input.current)};input.current.metrics[0].observation.value=135;
 const preview=await POST(req({action:'preview',input}));expect(preview.status).toBe(200);expect((await preview.json()).saved).toBe(false);expect(m.records).toHaveLength(2);
 const uploaded=await POST(req({action:'run',input,idempotencyKey:'upload-http'}));expect(uploaded.status).toBe(201);expect((await uploaded.json()).trial.data.mode).toBe('user-provided');
 expect((await GET(new Request('https://portal.test?runId='+s.runId))).status).toBe(200);
 expect((await (await GET(new Request('https://portal.test'))).json()).runs.length).toBe(3);
 const replay=await POST(req({action:'replay',runId:s.runId,idempotencyKey:'replay-http'}));expect(replay.status).toBe(201);expect((await replay.json()).replayResult).toBe('identical');
 for(const format of ['html','json']){const r=await POST(req({action:'export',runId:s.runId,format}));expect(r.status).toBe(200);expect(r.headers.get('content-security-policy')).toContain('sandbox');expect(await r.text()).toContain(format==='html'?'draft-only':'baselineRunId');}
 const feedback=await POST(req({action:'feedback',runId:s.runId,rating:'helpful',comment:'Source locator checked'}));expect(feedback.status).toBe(200);expect(m.append).toHaveBeenCalledTimes(3);
 m.append.mockRejectedValue(Error('event save failure'));expect((await POST(req({action:'export',runId:s.runId,format:'json'}))).status).toBe(503);
 mocks.auth.mockResolvedValue({id:B});expect((await GET(new Request('https://portal.test?runId='+s.runId))).status).toBe(404);expect((await POST(req({action:'preview',input}))).status).toBe(404);expect((await (await GET(new Request('https://portal.test'))).json()).runs).toEqual([]);
 mocks.auth.mockRejectedValue({status:403});expect((await POST(req({action:'export',runId:s.runId,format:'json'}))).status).toBe(403);
});
it('catalog/card parity has no live label',()=>{expect(financeCapabilityRoute('research.company-update')).toBe('/finance/lab?skill=research.company-update');expect(financeRuntimeState('research.company-update')).toEqual({state:'available',modes:['sample','upload'],live:false});const html=renderToStaticMarkup(<FinanceNavigation only="company"/>);expect(html).toContain('公司跟踪更新');expect(html).toContain('样例 / 上传已开放');});
