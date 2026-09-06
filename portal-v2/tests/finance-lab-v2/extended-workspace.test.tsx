// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import ExtendedWorkspace from '@/components/finance-lab-v2/ExtendedWorkspace';
import { dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, macroTracker, stockMonitoring } from '@/lib/finance-lab-v2/calculations';
let root: Root; let host: HTMLDivElement;
const skillId = 'equity.dcf-workbook';
const sampleId = `${skillId}@2.0.0:synthetic-1`;
const saved = { runId: '11111111-1111-4111-8111-111111111111', input: dcfWorkbook.sample, output: dcfWorkbook.calculate(dcfWorkbook.sample), meta: { mode: 'sample', version: '2.0.0', inputHash: 'input-hash', outputHash: 'output-hash' }, replayResult: 'not_requested' };
afterEach(async () => { if(root) await act(async()=>root.unmount()); host?.remove(); vi.unstubAllGlobals(); });
async function mount(id=skillId, allowed=true) { (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);await act(async()=>root.render(<StrictMode><div className="finance-lab"><ExtendedWorkspace skillId={id} allowed={allowed}/></div></StrictMode>)); }
const button=(text:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===text)!;
async function edit(path:string,value:string) { const node=host.querySelector(`[data-path="${path}"]`) as HTMLInputElement;expect(node).not.toBeNull();await act(async()=>{Object.getOwnPropertyDescriptor(node.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));}); }
it('mount only reads; cloud sample becomes an editable business form, blank is not zero', async()=>{
 const fetcher=vi.fn(async(url:string)=>Response.json(url.includes('sample=true')?{input:dcfWorkbook.sample,sampleId}:{runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();
 expect(fetcher.mock.calls.every(c=>!String(c[0]).includes('localhost'))).toBe(true);expect(host.textContent).toContain('固定合成样例');
 await edit('wacc','');expect(button('运行当前输入').disabled).toBe(true);await edit('wacc','0.2');expect(button('运行当前输入').disabled).toBe(false);expect(host.textContent).toContain('样例改编');
});
it('saved output survives edits, current run is explicitly derived, feedback uses saved run', async()=>{
 const fetcher=vi.fn(async(url:string,init?:RequestInit)=>Response.json(init?.method==='POST'?saved:url.includes('sample=true')?{input:dcfWorkbook.sample,sampleId}:{runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();
 await act(async()=>button('运行固定样例').click());await edit('netDebt','200');expect(host.textContent).toContain('输入已修改');expect(host.textContent).toContain(saved.runId);
 await act(async()=>button('运行当前输入').click());const posted=fetcher.mock.calls.filter(c=>c[1]?.method==='POST').at(-1)!;expect(JSON.parse(String(posted[1]?.body))).toMatchObject({action:'run',mode:'sample_derived',derivedFromSampleId:sampleId,input:{netDebt:200}});
 await act(async()=>button('版本与反馈').click());await act(async()=>button('有帮助').click());expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1]?.body))).toMatchObject({action:'feedback',runId:saved.runId});
});
it('uncertain failure retry retains the same idempotency key', async()=>{
 let failed=true;const fetcher=vi.fn(async(url:string,init?:RequestInit)=>init?.method==='POST'?Response.json(failed?{error:{message:'服务暂不可用'}}:saved,{status:failed?503:201}):Response.json(url.includes('sample=true')?{input:dcfWorkbook.sample,sampleId}:{runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();
 await act(async()=>button('运行固定样例').click());failed=false;await act(async()=>button('重试上次请求').click());const bodies=fetcher.mock.calls.filter(c=>c[1]?.method==='POST').map(c=>JSON.parse(String(c[1]?.body)));expect(bodies[0].idempotencyKey).toBe(bodies[1].idempotencyKey);
});
it('denied workspace does not fetch or expose a run control', async()=>{const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);await mount(skillId,false);expect(fetcher).not.toHaveBeenCalled();expect(button('运行固定样例')).toBeUndefined();});
for(const [skill,path,value] of [[dcfWorkbook,'wacc','0.2'],[sensitivityAnalysis,'base.netDebt','200'],[candlestickAnalysis,'bars.0.close','100'],[macroTracker,'observations.0.value','3.2'],[stockMonitoring,'rules.0.threshold','200']] as const)it(`${skill.id}: business field serializes a real numeric edit`,async()=>{
 const fetcher=vi.fn(async(url:string,init?:RequestInit)=>Response.json(init?.method==='POST'?{error:'Stop before cloud persistence'}:url.includes('sample=true')?{input:skill.sample,sampleId:`${skill.id}@2.0.0:synthetic-1`}:{runs:[]},{status:init?.method==='POST'?422:200}));vi.stubGlobal('fetch',fetcher);await mount(skill.id);await edit(path,value);await act(async()=>button('运行当前输入').click());const post=fetcher.mock.calls.find(c=>c[1]?.method==='POST')!;const body=JSON.parse(String(post[1]?.body));expect(path.split('.').reduce((v,k)=>v[k],body.input)).toBe(Number(value));expect(body.mode).toBe('sample_derived');
});
it('failed sample loading can be retried without an automatic run',async()=>{
 let failed=true;const fetcher=vi.fn(async(url:string)=>url.includes('sample=true')?Response.json(failed?{error:'读取暂时失败'}:{input:dcfWorkbook.sample,sampleId},{status:failed?503:200}):Response.json({runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();expect(button('重新读取教学输入')).toBeDefined();failed=false;await act(async()=>button('重新读取教学输入').click());expect(host.querySelector('[data-path="wacc"]')).not.toBeNull();
});
it('skill changes preserve separate drafts and late results cannot overwrite the new skill',async()=>{
 let resolve!:(response:Response)=>void;const fetcher=vi.fn(async(url:string,init?:RequestInit)=>init?.method==='POST'?new Promise<Response>(r=>{resolve=r;}):Response.json(url.includes('sample=true')?{input:url.includes('stock-monitoring')?stockMonitoring.sample:dcfWorkbook.sample,sampleId:url.includes('stock-monitoring')?'monitor-sample':sampleId}:{runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();await edit('wacc','0.2');await act(async()=>button('运行当前输入').click());
 await act(async()=>root.render(<StrictMode><div className="finance-lab"><ExtendedWorkspace skillId="equity.stock-monitoring" allowed/></div></StrictMode>));await act(async()=>resolve(Response.json(saved)));expect(host.textContent).not.toContain(saved.runId);expect(host.querySelector('[data-path="rules.0.threshold"]')).not.toBeNull();
 await act(async()=>root.render(<StrictMode><div className="finance-lab"><ExtendedWorkspace skillId={skillId} allowed/></div></StrictMode>));expect((host.querySelector('[data-path="wacc"]') as HTMLInputElement).value).toBe('0.2');expect(host.textContent).toContain(saved.runId);
});
