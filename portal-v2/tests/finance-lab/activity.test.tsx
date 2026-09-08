// @vitest-environment jsdom
import React,{act,StrictMode} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import FinanceLab from '@/components/finance-lab/FinanceLab';
let host:HTMLDivElement,root:Root;
const allowed=['equity.trading-comps','research.company-onepager'];
async function visit(id:string,grants=allowed){await act(async()=>root.render(<StrictMode><FinanceLab key={id} initialSkill={id} allowedSkills={grants} enabledSkills={grants}/></StrictMode>));}
async function mount(grants=allowed){(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);window.history.replaceState(null,'','/playground/equity.trading-comps?runId=private-do-not-record');await visit('equity.trading-comps',grants);}
afterEach(async()=>{if(root)await act(async()=>root.unmount());host?.remove();vi.unstubAllGlobals();});
it('route visits record exact skill once in StrictMode without run IDs or finance submissions',async()=>{
 const fetcher=vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>(async url=>url==='/api/activity'?new Response(null,{status:204}):Response.json({runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();
 await visit('equity.trading-comps');await visit('research.company-onepager');await visit('equity.trading-comps');
 const posts=fetcher.mock.calls.filter(([,init])=>init?.method==='POST');expect(posts.map(([url,init])=>({url,body:JSON.parse(String(init?.body))}))).toEqual(['equity.trading-comps','research.company-onepager','equity.trading-comps'].map(skillId=>({url:'/api/activity',body:{route:'/finance/lab',skillId}})));expect(JSON.stringify(posts)).not.toContain('private-do-not-record');
});
it('no unauthorized view or finance request is emitted',async()=>{const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);await mount([]);expect(fetcher).not.toHaveBeenCalled();});
it('telemetry failure cannot block a workspace or submit a run',async()=>{const fetcher=vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>(async url=>{if(url==='/api/activity')throw Error('offline telemetry');return Response.json({runs:[]});});vi.stubGlobal('fetch',fetcher);await mount();await visit('research.company-onepager');expect(host.querySelector('h1')?.textContent).toBe('公司一页纸');expect(fetcher.mock.calls.filter(([url,init])=>init?.method==='POST'&&url!=='/api/activity')).toHaveLength(0);});
