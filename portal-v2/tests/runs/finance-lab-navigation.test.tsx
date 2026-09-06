// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { RunHistory } from '@/components/runs/RunHistory';
import { RunDetailView } from '@/components/runs/RunDetailView';
import { FINANCE_LAB_MODELS, financeLabRunLink } from '@/lib/runs/finance-lab-routing';
let root: Root, host: HTMLDivElement;
afterEach(async()=>{if(root)await act(async()=>root.unmount());host?.remove();vi.unstubAllGlobals();});
async function mount(view:React.ReactNode){
 (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
 host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);
 await act(async()=>root.render(view));await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
}
it('all 19 history entries link to their saved Lab input without invoking generic replay',async()=>{
 const items=FINANCE_LAB_MODELS.map((model,i)=>({id:`11111111-1111-4111-8111-${String(i).padStart(12,'0')}`,modelId:model.id,modelName:model.name,modelVersion:'2.0.0',createdAt:'2026-09-01T00:00:00Z',status:'succeeded',provenanceStatus:'partial',replayResult:'not_requested'}));
 const fetcher=vi.fn(async()=>Response.json({items,nextCursor:null}));vi.stubGlobal('fetch',fetcher);
 await mount(<RunHistory models={FINANCE_LAB_MODELS} admin={false}/>);
 const links=[...host.querySelectorAll('a')];expect(links).toHaveLength(19);
 items.forEach((item,i)=>expect(links[i].getAttribute('href')).toBe(financeLabRunLink(item)));
 expect(host.textContent).toContain('重新分析（非确定性重放）');expect(host.textContent).toContain('确定性重放');
 expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0]).toEqual(['/api/runs?',{cache:'no-store'}]);
});
it.each(['research','calculation'])('direct old detail URL hands off %s without exposing unchecked artifacts or action buttons',async kind=>{
 const model=FINANCE_LAB_MODELS.find(m=>m.kind===kind)!,runId='11111111-1111-4111-8111-111111111111';
 const fetcher=vi.fn(async()=>Response.json({financeLab:{modelId:model.id,skillId:model.skillId}}));vi.stubGlobal('fetch',fetcher);
 await mount(<RunDetailView runId={runId} admin={false} replayEnabled eventsEnabled/>);
 expect(host.querySelector('a')?.getAttribute('href')).toBe(financeLabRunLink({id:runId,modelId:model.id}));
 expect(host.querySelectorAll('button,pre')).toHaveLength(0);expect(host.textContent).not.toContain('按原版本重放');expect(fetcher).toHaveBeenCalledTimes(1);
});
