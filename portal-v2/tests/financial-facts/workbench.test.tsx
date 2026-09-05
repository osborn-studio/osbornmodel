// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import FinancialFacts from "@/components/finance/FinancialFacts";
import { calculate, sampleInput } from "@/lib/finance-kernels/financial-facts";
let root: Root; let host: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); vi.unstubAllGlobals(); });
async function mount() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  await act(async () => root.render(<StrictMode><FinancialFacts allowedSkills={["finance.data-search", "finance.earnings-interpretation", "finance.operating-analysis"]} /></StrictMode>));
}
function button(label: string) { const b = [...host.querySelectorAll("button")].find(b => b.textContent === label); expect(b).toBeDefined(); return b!; }
describe("interactive workbench without a local service", () => {
  it("StrictMode never submits on mount; one click runs once, edits invalidate saved export", async () => {
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      if (init?.method === "POST") return Response.json({ runId: "run-a", input: sampleInput, output: calculate(sampleInput,"finance.data-search"), trial: { mode: "sample", outcome: { status: "succeeded" } }, replayResult: "not_requested" });
      return Response.json({ runs: [] });
    }); vi.stubGlobal("fetch", fetcher); await mount();
    expect(fetcher.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(0);
    expect(button("导出 JSON").disabled).toBe(true);
    await act(async () => button("一键运行合成样例").click());
    expect(fetcher.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(1);
    expect(button("导出 JSON").disabled).toBe(false);
    const editor = host.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editor, JSON.stringify({ ...sampleInput, query: {...sampleInput.query, text:"revenue"} }));
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(button("导出 JSON").disabled).toBe(true);
    expect(host.textContent).toContain("编辑内容未保存");
    expect(host.querySelector("iframe")?.getAttribute("sandbox")).toBe("");

  });
  it("save failure is visible and retries retain the idempotency key", async () => {
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? Response.json({ error: "Run save failed" }, { status: 503 }) : Response.json({ runs: [] }));
    vi.stubGlobal("fetch", fetcher); await mount();
    await act(async () => button("保存事实运行").click()); expect(host.querySelector('[role="alert"]')?.textContent).toContain("Run save failed");
    expect(button("导出 HTML").disabled).toBe(true);
    await act(async () => button("保存事实运行").click());
    const bodies = fetcher.mock.calls.filter(c => c[1]?.method === "POST").map(c => JSON.parse(String(c[1]?.body)));
    expect(bodies).toHaveLength(2); expect(bodies[0].idempotencyKey).toBe(bodies[1].idempotencyKey);
  });
});
it("JSON file upload keeps upload mode and rejects files above 64 KiB", async()=>{
 const fetcher=vi.fn(async(_url:unknown,init?:RequestInit)=>init?.method==="POST"?Response.json({error:"save failed"},{status:503}):Response.json({runs:[]}));vi.stubGlobal("fetch",fetcher);await mount();
 const file=host.querySelector('input[type="file"]')!;
 const input=structuredClone(sampleInput);input.query.text="revenue";
 await act(async()=>{Object.defineProperty(file,"files",{configurable:true,value:[{size:1000,text:async()=>JSON.stringify(input)}]});file.dispatchEvent(new Event("change",{bubbles:true}));});
 expect(host.querySelector("textarea")!.value).toContain('"revenue"');
 await act(async()=>button("保存事实运行").click());
 const posted=JSON.parse(String(fetcher.mock.calls.find(c=>c[1]?.method==="POST")![1]!.body));expect(posted.mode).toBe("upload");expect(posted.input.query.text).toBe("revenue");
 await act(async()=>{Object.defineProperty(file,"files",{configurable:true,value:[{size:65537,text:async()=>"{}"}]});file.dispatchEvent(new Event("change",{bubbles:true}));});
 expect(host.textContent).toContain("JSON exceeds 64 KiB");
});
it('query/filter and mode switching share one draft, recompute immediately, and do not grant another mode',async()=>{
 const fetcher=vi.fn(async()=>Response.json({runs:[]}));vi.stubGlobal('fetch',fetcher);await mount();
 const input=host.querySelector('[aria-label="搜索当前事实"]') as HTMLInputElement;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'not-found');input.dispatchEvent(new Event('input',{bubbles:true}));});
 expect(host.textContent).toContain('没有匹配事实');
 await act(async()=>button('财报解读').click());expect(host.textContent).toContain('前期变化');expect(host.querySelector('textarea')!.value).toContain('not-found');
 await act(async()=>button('经营分析').click());expect(host.textContent).toContain('management-claim');expect(host.textContent).toContain('analyst-inference');
 const draft=structuredClone(sampleInput);draft.facts.find(f=>f.id==='volume')!.value=60;
 const editor=host.querySelector('textarea')!;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(editor,JSON.stringify(draft));editor.dispatchEvent(new Event('input',{bubbles:true}));});
 expect(host.textContent).toContain('unreconciled');
 await act(async()=>root.render(<FinancialFacts allowedSkills={['finance.operating-analysis']}/>));
 expect(host.querySelector('[aria-label="能力模式"]')!.textContent).not.toContain('财报解读');
});
it('unknown or multibyte oversized upload fails visibly and preserves the current draft',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({runs:[]})));await mount();const initial=host.querySelector('textarea')!.value,file=host.querySelector('input[type="file"]')!;
 for(const text of [JSON.stringify({...sampleInput,unknown:true}),'中'.repeat(22000)]){
  await act(async()=>{Object.defineProperty(file,'files',{configurable:true,value:[{size:100,text:async()=>text}]});file.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(host.querySelector('[role="alert"]')).not.toBeNull();expect(host.querySelector('textarea')!.value).toBe(initial);
 }
});
it('partial period/currency filters stay editable until corrected',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({runs:[]})));await mount();
 for(const [field,partial,valid] of [['period','2','2026Q2'],['currency','U','USD']]){
  const control=host.querySelector(`[aria-label="${field} 筛选"]`) as HTMLInputElement;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(control,partial);control.dispatchEvent(new Event('input',{bubbles:true}));});
  expect(host.querySelector(`[aria-label="${field} 筛选"]`)).not.toBeNull();expect(button('保存事实运行').disabled).toBe(true);
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(control,valid);control.dispatchEvent(new Event('input',{bubbles:true}));});expect(button('保存事实运行').disabled).toBe(false);
 }
});
