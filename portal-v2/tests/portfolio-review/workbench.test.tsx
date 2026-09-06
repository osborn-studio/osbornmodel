// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import PortfolioReview from "@/components/finance/PortfolioReview";
import { calculate, sampleInput } from "@/lib/finance-kernels/portfolio-review";
let root: Root; let host: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); vi.unstubAllGlobals(); });
async function mount() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  await act(async () => root.render(<StrictMode><PortfolioReview allowedSkills={["equity.transaction-comps", "finance.portfolio-diagnosis", "finance.investment-review"]} /></StrictMode>));
}
function button(label: string) { const b = [...host.querySelectorAll("button")].find(b => b.textContent === label); expect(b).toBeDefined(); return b!; }
describe("interactive workbench without a local service", () => {
  it("StrictMode never submits on mount; one click runs once, edits invalidate saved export", async () => {
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      if (init?.method === "POST") return Response.json({ runId: "run-a", input: sampleInput, output: calculate(sampleInput,"equity.transaction-comps"), trial: { mode: "sample", outcome: { status: "succeeded" } }, replayResult: "not_requested" });
      return Response.json({ runs: [] });
    }); vi.stubGlobal("fetch", fetcher); await mount();
    expect(fetcher.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(0);
    expect(button("导出 JSON").disabled).toBe(true);
    await act(async () => button("一键运行合成样例").click());
    expect(fetcher.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(1);
    expect(button("导出 JSON").disabled).toBe(false);
    const editor = host.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editor, JSON.stringify({ ...sampleInput, portfolio:{...sampleInput.portfolio,positions:[{...sampleInput.portfolio.positions[0],shares:20}]} }));
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(button("导出 JSON").disabled).toBe(true);
    expect(host.textContent).toContain("编辑内容未保存");
    expect(host.querySelector('iframe')).toBeNull();

  });
  it("save failure is visible and retries retain the idempotency key", async () => {
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? Response.json({ error: "Run save failed" }, { status: 503 }) : Response.json({ runs: [] }));
    vi.stubGlobal("fetch", fetcher); await mount();
    await act(async () => button("保存当前运行").click()); expect(host.querySelector('[role="alert"]')?.textContent).toContain("Run save failed");
    expect(button("导出 HTML").disabled).toBe(true);
    await act(async () => button("保存当前运行").click());
    const bodies = fetcher.mock.calls.filter(c => c[1]?.method === "POST").map(c => JSON.parse(String(c[1]?.body)));
    expect(bodies).toHaveLength(2); expect(bodies[0].idempotencyKey).toBe(bodies[1].idempotencyKey);
  });
});
it("JSON file upload keeps upload mode and rejects files above 64 KiB", async()=>{
 const fetcher=vi.fn(async(_url:unknown,init?:RequestInit)=>init?.method==="POST"?Response.json({error:"save failed"},{status:503}):Response.json({runs:[]}));vi.stubGlobal("fetch",fetcher);await mount();
 const file=host.querySelector('input[type="file"]')!;
 const input=structuredClone(sampleInput);input.portfolio.positions[0].shares=20;
 await act(async()=>{Object.defineProperty(file,"files",{configurable:true,value:[{size:1000,text:async()=>JSON.stringify(input)}]});file.dispatchEvent(new Event("change",{bubbles:true}));});
 expect(host.querySelector("textarea")!.value).toContain('"shares": 20');
 await act(async()=>button("保存当前运行").click());
 const posted=JSON.parse(String(fetcher.mock.calls.find(c=>c[1]?.method==="POST")![1]!.body));expect(posted.mode).toBe("upload");expect(posted.input.portfolio.positions[0].shares).toBe(20);
 await act(async()=>{Object.defineProperty(file,"files",{configurable:true,value:[{size:65537,text:async()=>"{}"}]});file.dispatchEvent(new Event("change",{bubbles:true}));});
 expect(host.textContent).toContain("JSON exceeds 64 KiB");
});
it('switches independently permissioned modes while sharing the current unsaved document',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({runs:[]})));await mount();
 await act(async()=>button('持仓诊断').click());expect(host.textContent).toContain('跨币种合计：unavailable');
 const editor=host.querySelector('textarea')!;const input=structuredClone(sampleInput);input.portfolio.positions[0].shares=20;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(editor,JSON.stringify(input));editor.dispatchEvent(new Event('input',{bubbles:true}));});
 expect(host.textContent).toContain('2,400');
 await act(async()=>button('投资复盘').click());expect(host.textContent).toContain('原始决策快照');expect(JSON.parse(editor.value).portfolio.positions[0].shares).toBe(20);
 await act(async()=>root.render(<PortfolioReview allowedSkills={['finance.investment-review']}/>));expect(host.querySelector('[aria-label="能力模式"]')!.textContent).not.toContain('持仓诊断');
});
it('CSV upload creates an unsaved user-provided preview and preserves visible provenance',async()=>{
 const {inputCSV}=await import('@/lib/finance-kernels/portfolio-review/csv');vi.stubGlobal('fetch',vi.fn(async()=>Response.json({runs:[]})));await mount();
 const file=host.querySelector('[aria-label="positions CSV"]')!;const csv=inputCSV(sampleInput,'positions').replace('"10"','"20"');
 await act(async()=>{Object.defineProperty(file,'files',{configurable:true,value:[{size:csv.length,text:async()=>csv}]});file.dispatchEvent(new Event('change',{bubbles:true}));});
 const value=JSON.parse(host.querySelector('textarea')!.value);expect(value.portfolio.positions[0].shares).toBe(20);expect(value.coverage).toBe('user-provided');expect(button('导出 CSV').disabled).toBe(true);expect(host.textContent).toContain('Synthetic workbook');
});
it('revoking every allowed mode removes the workbench and retained artifacts',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json({runs:[]})));await mount();await act(async()=>root.render(<PortfolioReview allowedSkills={[]}/>));expect(host.querySelector('section')).toBeNull();});
