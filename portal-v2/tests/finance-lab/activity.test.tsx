// @vitest-environment jsdom
import React,{act,StrictMode} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import FinanceLab from '@/components/finance-lab/FinanceLab';
let host:HTMLDivElement,root:Root;
afterEach(async()=>{if(root)await act(async()=>root.unmount());host?.remove();vi.unstubAllGlobals();});
async function mount(allowedSkills=['equity.trading-comps','research.company-onepager']){
 (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);
 window.history.replaceState(null,'','/finance/lab?skill=equity.trading-comps&runId=private-do-not-record');
 await act(async()=>root.render(<StrictMode><FinanceLab initialSkill="equity.trading-comps" allowedSkills={allowedSkills} enabledSkills={allowedSkills}/></StrictMode>));
}
it('tracks initial and changed authorized skill once in StrictMode; typing and repeated selection do not run finance actions',async()=>{
 const fetcher=vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>(async url=>url==='/api/activity'?new Response(null,{status:204}):Response.json({runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();
 const select=async(id:string)=>act(async()=>{(host.querySelector(`[data-skill="${id}"]`) as HTMLButtonElement).click();});
 await select('equity.trading-comps');await select('research.company-onepager');await select('equity.trading-comps');
 const search=host.querySelector('input[type="search"]')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'company');search.dispatchEvent(new Event('input',{bubbles:true}));});
 const posts=fetcher.mock.calls.filter(([,init])=>init?.method==='POST');
 expect(posts.map(([url,init])=>({url,body:JSON.parse(String(init?.body))}))).toEqual(['equity.trading-comps','research.company-onepager','equity.trading-comps'].map(skillId=>({url:'/api/activity',body:{route:'/finance/lab',skillId}})));
 expect(JSON.stringify(posts)).not.toContain('private-do-not-record');
});
it('does not emit an unauthorized/anonymous-equivalent view or any finance request',async()=>{const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);await mount([]);expect(fetcher).not.toHaveBeenCalled();});
it('telemetry failure does not block skill navigation or submit a run',async()=>{
 const fetcher=vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>(async url=>{if(url==='/api/activity')throw Error('offline telemetry');return Response.json({runs:[]});});vi.stubGlobal('fetch',fetcher);await mount();
 await act(async()=>(host.querySelector('[data-skill="research.company-onepager"]') as HTMLButtonElement).click());expect(host.querySelector('h1')?.textContent).toBe('公司一页纸');expect(fetcher.mock.calls.filter(([url,init])=>init?.method==='POST'&&url!=='/api/activity')).toHaveLength(0);
});
