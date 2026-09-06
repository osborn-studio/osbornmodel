// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import TradingComps from "@/components/valuation-workbench/TradingComps";
import { calculate, sampleInput } from "@/lib/finance-kernels/trading-comps";
let root: Root; let host: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); vi.unstubAllGlobals(); });
async function mount() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  await act(async () => root.render(<StrictMode><TradingComps /></StrictMode>));
}
function button(label: string) { const b = [...host.querySelectorAll("button")].find(b => b.textContent === label); expect(b).toBeDefined(); return b!; }
describe("interactive workbench without a local service", () => {
  it("StrictMode never submits on mount; one click runs once, edits invalidate saved export", async () => {
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      if (init?.method === "POST") return Response.json({ runId: "run-a", input: sampleInput, output: calculate(sampleInput), trial: { mode: "sample", outcome: { status: "succeeded" } }, replayResult: "not_requested" });
      return Response.json({ runs: [] });
    }); vi.stubGlobal("fetch", fetcher); await mount();
    expect(fetcher.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(0);
    expect(button("导出 JSON").disabled).toBe(true);
    await act(async () => button("一键运行合成样例").click());
    expect(fetcher.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(1);
    expect(button("导出 JSON").disabled).toBe(false);
    const included = host.querySelector('input[aria-label="纳入 AAA"]') as HTMLInputElement;
    await act(async () => included.click());
    expect(host.textContent).toContain("USER_EXCLUDED");
    expect(button("导出 JSON").disabled).toBe(true); expect(host.textContent).toContain("未保存预览");
    expect(fetcher.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(1);
    await act(async () => button("添加同业").click()); expect(host.textContent).toContain("MISSING_SOURCE");
  });
  it("save failure is visible and retries retain the idempotency key", async () => {
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => init?.method === "POST" ? Response.json({ error: "Run save failed" }, { status: 503 }) : Response.json({ runs: [] }));
    vi.stubGlobal("fetch", fetcher); await mount();
    await act(async () => button("运行并保存").click()); expect(host.querySelector('[role="alert"]')?.textContent).toContain("Run save failed");
    expect(button("导出 CSV").disabled).toBe(true);
    await act(async () => button("运行并保存").click());
    const bodies = fetcher.mock.calls.filter(c => c[1]?.method === "POST").map(c => JSON.parse(String(c[1]?.body)));
    expect(bodies).toHaveLength(2); expect(bodies[0].idempotencyKey).toBe(bodies[1].idempotencyKey);
  });
});
