// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import React,{act,StrictMode} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import CompanyUpdate from '@/components/company-research/CompanyUpdate';
import {adaptOnePager,demoCurrent,calculate} from '@/lib/finance-kernels/company-update';
import {sampleInput} from '@/lib/finance-kernels/company-onepager';
let root:Root,host:HTMLDivElement;
afterEach(async()=>{if(root)await act(async()=>root.unmount());host?.remove();vi.unstubAllGlobals();});
async function mount(){(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);await act(async()=>root.render(<StrictMode><CompanyUpdate/></StrictMode>));}
function button(label:string){const b=[...host.querySelectorAll('button')].find(b=>b.textContent===label);expect(b).toBeDefined();return b!;}
const baseline={runId:'11111111-1111-4111-8111-111111111111',snapshot:adaptOnePager(sampleInput,'11111111-1111-4111-8111-111111111111'),outputHash:'sha256:base',snapshotDigest:'sha256:snapshot'};
const current=demoCurrent(baseline.snapshot);
const saved={runId:'22222222-2222-4222-8222-222222222222',input:{baselineRunId:baseline.runId,baseline,current},output:calculate(baseline.snapshot,current),trial:{mode:'sample'},replayResult:'not_requested'};
it('synthetic click resolves baseline; edits immediately preview unsaved facts without a POST',async()=>{
 const fetcher=vi.fn(async(_u:unknown,init?:RequestInit)=>Response.json(init?.method==='POST'?saved:{runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();expect(fetcher.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);
 await act(async()=>button('一键合成更新样例').click());expect(button('导出更新 JSON').disabled).toBe(false);
 const editor=host.querySelector('textarea')!,next=structuredClone(current);next.metrics[0].observation.value=150;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(editor,JSON.stringify(next));editor.dispatchEvent(new Event('input',{bubbles:true}));});
 expect(host.textContent).toContain('即时预览 · 未保存');expect(button('导出更新 JSON').disabled).toBe(true);expect(host.querySelector('iframe')!.srcdoc).toContain('150');expect(host.querySelector('iframe')!.getAttribute('sandbox')).toBe('');expect(fetcher.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(1);
 await act(async()=>button('保存新更新').click());const body=JSON.parse(String(fetcher.mock.calls.filter(c=>c[1]?.method==='POST')[1][1]?.body));expect(body.input.baselineRunId).toBe(baseline.runId);expect(body.input).not.toHaveProperty('baseline');
});
it('response-loss retry retains key and exposes failure',async()=>{const fetcher=vi.fn(async(_u:unknown,init?:RequestInit)=>init?.method==='POST'?Response.json({error:'Run save failed'},{status:503}):Response.json({runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();await act(async()=>button('一键合成更新样例').click());await act(async()=>button('一键合成更新样例').click());expect(host.querySelector('[role="alert"]')?.textContent).toContain('Run save failed');const bodies=fetcher.mock.calls.filter(c=>c[1]?.method==='POST').map(c=>JSON.parse(String(c[1]?.body)));expect(bodies[0].idempotencyKey).toBe(bodies[1].idempotencyKey);});
it('baseline selector and JSON upload retain server lineage and immediately show no-change',async()=>{
 const fetcher=vi.fn(async(u:unknown)=>Response.json(String(u).includes('baselineRunId')?baseline:{runs:[{id:baseline.runId,modelId:'finance-company-onepager',createdAt:'2026-09-01'}]}));vi.stubGlobal('fetch',fetcher);await mount();
 const select=host.querySelector('select')!;await act(async()=>{select.value=baseline.runId;select.dispatchEvent(new Event('change',{bubbles:true}));});
 const uploaded=structuredClone(baseline.snapshot);uploaded.version_id='uploaded';uploaded.as_of='2026-09-02';
 const file=host.querySelector('input[type="file"]')!;Object.defineProperty(file,'files',{value:[{size:100,text:async()=>JSON.stringify(uploaded)}]});await act(async()=>file.dispatchEvent(new Event('change',{bubbles:true})));
 expect(host.textContent).toContain('No material changes');expect(host.textContent).toContain('No new evidence');expect(button('保存新更新').disabled).toBe(false);expect(fetcher.mock.calls.every(c=>!String(c[0]).includes('localhost'))).toBe(true);
});
