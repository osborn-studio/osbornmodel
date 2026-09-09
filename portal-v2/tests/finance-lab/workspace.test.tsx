// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import FinanceLab from '@/components/finance-lab/FinanceLab';
import { sampleDraft } from '@/lib/finance-lab/model';
import { LAB_SKILLS } from '@/lib/finance-lab/catalog';
import { sampleInput as onepagerSample } from '@/lib/finance-kernels/company-onepager';
import { adaptOnePager, demoCurrent, calculate as updateOutput } from '@/lib/finance-kernels/company-update';
let root: Root; let host: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); if(vi.isFakeTimers()){vi.runOnlyPendingTimers();vi.useRealTimers();} vi.unstubAllGlobals(); });
async function mount(initialSkill = 'equity.trading-comps', allowedSkills = ['equity.trading-comps','research.company-onepager']) {
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  await act(async () => root.render(<StrictMode><FinanceLab initialSkill={initialSkill} allowedSkills={allowedSkills} enabledSkills={allowedSkills}/></StrictMode>));
}
const button = (name: string) => [...host.querySelectorAll('button')].find(b => b.textContent === name)!;
function financePost([url,init]:[string,RequestInit?]) {
 if(init?.method!=='POST')return false;
 if(url!=='/api/activity')return true;
 const body=JSON.parse(String(init.body));expect(Object.keys(body).sort()).toEqual(['route','skillId']);expect(body.route).toBe('/finance/lab');expect(LAB_SKILLS.some(s=>s.id===body.skillId)).toBe(true);return false;
}
const saved = { runId: 'saved-a', input: sampleDraft('equity.trading-comps'), output: { status: 'succeeded', peers: [], statistics: {}, excluded: [], gaps: [] }, trial: { mode: 'sample', version: { engineVersion: '1.0.0' } }, replayResult: 'not_requested' };
it('mount never submits; saved result survives edits and feedback binds the saved run', async () => {
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === 'POST' ? saved : { runs: [] }));
  vi.stubGlobal('fetch', fetcher); await mount();
  expect(fetcher.mock.calls.filter(financePost)).toHaveLength(0);
  await act(async () => button('运行固定样例').click());
  expect(host.textContent).toContain('saved-a');
  await act(async () => (host.querySelector('[data-path="peers.0.comparable"]') as HTMLInputElement).click());
  expect(host.textContent).toContain('输入已修改'); expect(host.textContent).toContain('saved-a');
  await act(async () => button('版本与反馈').click());
  await act(async () => button('有帮助').click());
  const last = fetcher.mock.calls.at(-1)!;
  expect(last[0]).toBe('/api/runs/saved-a/events');
  expect(JSON.parse(String(last[1]?.body))).toMatchObject({ kind: 'feedback' });
});
it('503 retries preserve idempotency key; 422/429 are actionable and recoverable', async () => {
  let status = 503;
  const fetcher = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST' ? Response.json(status ? { error: 'server detail' } : saved, { status: status || 200 }) : Response.json({ runs: [] }));
  vi.stubGlobal('fetch', fetcher); await mount();
  await act(async () => button('运行固定样例').click()); expect(host.textContent).toContain('服务暂不可用');
  status = 422; await act(async () => button('重试').click()); expect(host.textContent).toContain('输入未通过校验');
  status = 429; await act(async () => button('重试').click()); expect(host.textContent).toContain('请求过于频繁');
  status = 0; await act(async () => button('重试').click()); expect(host.textContent).toContain('saved-a');
  const bodies = fetcher.mock.calls.filter(financePost).map(c => JSON.parse(String(c[1]?.body)));
  expect(new Set(bodies.map(b => b.idempotencyKey)).size).toBe(1);
});
it('an unavailable workspace cannot run or fetch and has no nested discovery navigation', async () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  await mount('research.industry-onepager', []);
  expect(host.textContent).toContain('此技能尚未开放给当前账号'); expect(button('运行固定样例')).toBeUndefined(); expect(fetcher).not.toHaveBeenCalled();
  expect(host.querySelector('nav[aria-label="金融技能"]')).toBeNull();
});
it('ignores late run response after switching skill and isolates results', async () => {
  let resolve!: (r: Response) => void;
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => url==='/api/activity'?Promise.resolve(new Response(null,{status:204})):init?.method === 'POST' ? new Promise<Response>(r => { resolve = r; }) : Promise.resolve(Response.json({ runs: [] }))));
  await mount(); await act(async () => button('运行固定样例').click());
  await act(async () => root.render(<StrictMode><FinanceLab key="research.company-onepager" initialSkill="research.company-onepager" allowedSkills={['research.company-onepager']} enabledSkills={['research.company-onepager']}/></StrictMode>));
  await act(async () => resolve(Response.json(saved)));
  expect(host.textContent).not.toContain('saved-a'); expect(host.querySelectorAll('h1')).toHaveLength(1);
});
async function inputValue(path:string,value:string) {
 const input=host.querySelector(`[data-path="${path}"]`) as HTMLInputElement;
 expect(input,`business field ${path}`).not.toBeNull();
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
}
for(const skill of LAB_SKILLS.filter(s=>s.ready&&s.family!=='update'))it(`${skill.id}: form edits submit exact business value through cloud`,async()=>{
 const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>Response.json(init?.method==='POST'?{error:'test stops before persistence'}:{runs:[]},{status:init?.method==='POST'?422:200}));
 vi.stubGlobal('fetch',fetcher);await mount(skill.id,[skill.id]);
 await inputValue(skill.exercise.path.join('.'),String(skill.exercise.value));
 await act(async()=>button('运行当前输入').click());
 const post=fetcher.mock.calls.find(financePost);expect(post).toBeDefined();
 const request=JSON.parse(String(post![1]?.body));
 const value=skill.exercise.path.reduce((v,k)=>v[k],request.input);
 expect(value).toEqual(skill.exercise.value);expect(request.mode).toBe('upload');
});
it('blank then re-entered numeric field stays numeric and blocks an empty run',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({runs:[]})));await mount();
 await inputValue('peers.0.share_price','');expect(button('运行当前输入').disabled).toBe(true);
 await inputValue('peers.0.share_price','12');expect(button('运行当前输入').disabled).toBe(false);
});
it('company update explicitly initializes sample then reruns against the same retained baseline',async()=>{
 const baselineId='11111111-1111-4111-8111-111111111111',previous=adaptOnePager(onepagerSample,baselineId),current=demoCurrent(previous);
 const fixture={runId:'update-a',input:{baselineRunId:baselineId,baseline:{runId:baselineId,snapshot:previous},current},output:updateOutput(previous,current),trial:{mode:'sample',version:{engineVersion:'1.0.0'}}};
 const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>Response.json(init?.method==='POST'?fixture:{runs:[]}));vi.stubGlobal('fetch',fetcher);await mount('research.company-update',['research.company-update']);
 expect(button('运行当前输入').disabled).toBe(true);expect(fetcher.mock.calls.filter(financePost)).toHaveLength(0);
 await act(async()=>button('运行固定样例').click());await inputValue('current.metrics.0.observation.value','140');await act(async()=>button('运行当前输入').click());
 const body=JSON.parse(String(fetcher.mock.calls.filter(financePost).at(-1)![1]?.body));
 expect(body.input.baselineRunId).toBe(baselineId);expect(body.input.current.metrics[0].observation.value).toBe(140);expect(body).not.toHaveProperty('mode');expect(body.input).not.toHaveProperty('baseline');
});
it('history read, export and replay always use a saved run despite draft changes',async()=>{
 vi.useFakeTimers({toFake:['setTimeout']});
 const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
  if(init?.method==='POST'&&JSON.parse(String(init.body)).action==='export')return new Response('a,b');
  return Response.json(url.includes('?runId=')||init?.method==='POST'?saved:{runs:[{id:'saved-a',createdAt:'2026-09-01'}]});
 });
 vi.stubGlobal('fetch',fetcher);vi.stubGlobal('URL',class extends URL{static createObjectURL(){return 'blob:test';}static revokeObjectURL(){}});
 const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
 await mount();const select=[...host.querySelectorAll('select')].find(s=>s.textContent?.includes('2026-09-01 · saved-a'))!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(select,'saved-a');select.dispatchEvent(new Event('change',{bubbles:true}));});
 await inputValue('peers.0.share_price','99');
 await act(async()=>button('导出 CSV').click());
 await act(async()=>button('重放已保存运行').click());
 const posts=fetcher.mock.calls.filter(financePost).map(c=>JSON.parse(String(c[1]?.body)));
 expect(posts[0]).toEqual({action:'export',runId:'saved-a',format:'csv'});
 expect(posts[1]).toMatchObject({action:'replay',runId:'saved-a'});expect(posts[1]).not.toHaveProperty('input');
 expect((host.querySelector('[data-path="peers.0.share_price"]') as HTMLInputElement).value).toBe('99');
 expect(click).toHaveBeenCalledOnce();click.mockRestore();
});

import {DraftMemoryProvider} from '@/components/experience/DraftMemory';
it('shared frame retains edited inputs across route remounts without retaining an in-flight state',async()=>{
 const fetcher=vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>(async()=>Response.json({runs:[]}));vi.stubGlobal('fetch',fetcher);
 await mount();
 const show=async(id:string)=>act(async()=>root.render(<DraftMemoryProvider><FinanceLab key={id} initialSkill={id} allowedSkills={[id]} enabledSkills={[id]}/></DraftMemoryProvider>));
 await show('equity.trading-comps');await inputValue('peers.0.share_price','17');await show('research.company-onepager');await show('equity.trading-comps');
 expect((host.querySelector('[data-path="peers.0.share_price"]') as HTMLInputElement).value).toBe('17');expect(button('运行当前输入').disabled).toBe(false);expect(fetcher.mock.calls.filter(financePost)).toHaveLength(0);
});

it('a failed deep-link read does not hijack a later run retry',async()=>{
 let postCount=0;
 const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
  if(url==='/api/activity')return new Response(null,{status:204});
  if(url.includes('?runId='))return Response.json({error:'missing run'},{status:404});
  if(init?.method==='POST')return ++postCount===1?Response.json({error:'temporary'},{status:503}):Response.json(saved);
  return Response.json({runs:[]});
 });vi.stubGlobal('fetch',fetcher);await mount();
 await act(async()=>root.render(<FinanceLab key="deep" initialSkill="equity.trading-comps" initialRunId="missing" allowedSkills={['equity.trading-comps']} enabledSkills={['equity.trading-comps']}/>));
 expect(host.querySelector('[role=alert]')).not.toBeNull();
 await act(async()=>button('运行固定样例').click());expect(host.textContent).toContain('服务暂不可用');
 const reads=fetcher.mock.calls.filter(([url])=>url.includes('?runId=')).length;
 await act(async()=>button('重试').click());expect(host.textContent).toContain('saved-a');expect(postCount).toBe(2);
 expect(fetcher.mock.calls.filter(([url])=>url.includes('?runId=')).length).toBe(reads);
});

it('a missing saved-run deep link leaves the earlier tab draft intact',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('?runId=')?Response.json({error:'missing'},{status:404}):Response.json({runs:[]})));
 await mount();const show=async(initialRunId?:string)=>act(async()=>root.render(<DraftMemoryProvider><FinanceLab key={initialRunId??'draft'} initialSkill="equity.trading-comps" initialRunId={initialRunId} allowedSkills={['equity.trading-comps']} enabledSkills={['equity.trading-comps']}/></DraftMemoryProvider>));
 await show();await inputValue('peers.0.share_price','17');await show('missing');expect(host.querySelector('[role=alert]')).not.toBeNull();await show();
 expect((host.querySelector('[data-path="peers.0.share_price"]') as HTMLInputElement).value).toBe('17');
});
