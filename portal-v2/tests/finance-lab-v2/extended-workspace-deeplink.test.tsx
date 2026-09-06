// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import FinanceLab from '@/components/finance-lab/FinanceLab';
import { dcfWorkbook } from '@/lib/finance-lab-v2/calculations';
import { EXTENDED_SKILLS } from '@/lib/finance-lab-v2/catalog';
import { LAB_SKILLS } from '@/lib/finance-lab/catalog';
import { getResearchSample } from '../../../research-backend/src/finance-lab-v2/samples';
const skillId = 'equity.dcf-workbook', runId = '11111111-1111-4111-8111-111111111111';
const savedInput = { ...dcfWorkbook.sample, wacc: .15 };
const saved = { runId, input: savedInput, output: dcfWorkbook.calculate(savedInput), meta: { mode: 'sample_derived', version: '2.0.0', inputHash: 'test', outputHash: 'test' } };
let root: Root, host: HTMLDivElement;
function financePost([url,init]:[string,RequestInit?]) {
 if(init?.method!=='POST')return false;
 if(url!=='/api/activity')return true;
 const body=JSON.parse(String(init.body));expect(Object.keys(body).sort()).toEqual(['route','skillId']);expect(body.route).toBe('/finance/lab');expect(LAB_SKILLS.some(s=>s.id===body.skillId)).toBe(true);return false;
}
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); vi.unstubAllGlobals(); });
async function mount(initialSkill=skillId) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  window.history.replaceState(null, '', `/finance/lab?skill=${initialSkill}&runId=${runId}`);
  await act(async () => root.render(<StrictMode><FinanceLab initialSkill={initialSkill} initialRunId={runId} allowedSkills={[initialSkill, 'research.company-onepager']} enabledSkills={[initialSkill, 'research.company-onepager']}/></StrictMode>));
}
it('loads a saved run with GET only; StrictMode abort and a late response cannot overwrite a later draft', async () => {
  const reads: { finish: (response: Response) => void; signal?: AbortSignal | null }[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => url.includes('&runId=') ? new Promise<Response>(finish => reads.push({ finish, signal: init?.signal })) : Response.json(url.includes('sample=true') ? { input: dcfWorkbook.sample, sampleId: 'sample' } : { runs: [] }));
  vi.stubGlobal('fetch', fetcher); await mount();
  expect((host.querySelector('.ext-workspace fieldset') as HTMLFieldSetElement).disabled).toBe(true);
  await act(async () => reads.at(-1)!.finish(Response.json(saved)));
  expect((host.querySelector('[data-path="wacc"]') as HTMLInputElement).value).toBe('0.15');
  const field = host.querySelector('[data-path="wacc"]') as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '0.2'); field.dispatchEvent(new Event('input', { bubbles: true })); });
  const readCount = reads.length;
  await act(async () => (host.querySelector('[data-skill="research.company-onepager"]') as HTMLButtonElement).click());
  expect(new URLSearchParams(window.location.search).has('runId')).toBe(false);
  for (const read of reads.slice(0, -1)) await act(async () => read.finish(Response.json(saved)));
  await act(async () => (host.querySelector(`[data-skill="${skillId}"]`) as HTMLButtonElement).click());
  expect((host.querySelector('[data-path="wacc"]') as HTMLInputElement).value).toBe('0.2');
  expect(reads).toHaveLength(readCount); expect(host.textContent).toContain(runId);
  expect(fetcher.mock.calls.some(financePost)).toBe(false);
  expect(reads.filter(r => !r.signal?.aborted)).toHaveLength(0); // Successful initial read is cleaned up after its loaded marker is set.
});
it('owner denial is visible and never fabricates a saved result', async () => {
  const fetcher=vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>(async url => url.includes('&runId=') ? Response.json({ error: '没有找到此技能的本人运行。' }, { status: 404 }) : Response.json(url.includes('sample=true') ? { input: dcfWorkbook.sample, sampleId: 'sample' } : { runs: [] }));
  vi.stubGlobal('fetch',fetcher);
  await mount(); expect(host.querySelector('[role="alert"]')?.textContent).toContain('没有找到');
  expect(host.querySelector('.lab-run-identity')).toBeNull(); expect(host.textContent).not.toContain('云端已保存');
  await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='重新读取此保留运行')!.click());
  expect(fetcher.mock.calls.filter(([url])=>url.includes('&runId='))).toHaveLength(3);
  expect(fetcher.mock.calls.some(financePost)).toBe(false);
});
it.each(EXTENDED_SKILLS.filter(s=>s.kind==='research'))('$id loads retained source packets via GET without retaining or reanalyzing implicitly',async skill=>{
  const sample=getResearchSample(skill.id),packet={...sample.packet,question:'保留的合成测试问题，不代表模型生成。'};
  const fixture={runId,skillId:skill.id,input:{packet},mode:'sample_derived',version:'2.0.0',result:{facts:[],calculations:[],analysis:{items:[]},limitations:['仅用于只读界面测试，不是云端报告证明。']}};
  const fetcher=vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>(async url=>Response.json(url.includes('&runId=')?fixture:url.includes('sample=true')?sample:url.includes('jobs=true')?{jobs:[]}:{runs:[]}));
  vi.stubGlobal('fetch',fetcher);await mount(skill.id);
  expect((host.querySelector('[data-path="question"]') as HTMLTextAreaElement).value).toBe(packet.question);
  expect((host.querySelector('[data-path="documents.0.text"]') as HTMLTextAreaElement).value).toBe(packet.documents[0].text);
  expect(host.textContent).toContain(runId);expect(host.textContent).toContain('用保留材料重新分析');
  expect(fetcher.mock.calls.some(financePost)).toBe(false);
});
