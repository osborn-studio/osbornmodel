import { describe, expect, it, vi } from "vitest";
import { AnySearchProvider, parseAnySearchText } from "../src/providers/search/anysearch";

const MD = `## Search Results (2 results, 1789ms)

### 1. NVIDIA Announces Financial Results
- **URL**: https://investor.nvidia.com/news/x.aspx
- Record revenue of $81.6 billion, up 85% from a year ago...

### 2. NVIDIA Revenue 2012-2026 | NVDA
- **URL**: https://www.macrotrends.net/stocks/charts/NVDA/nvidia/revenue
- NVIDIA revenue for the twelve months ending April 30, 2026 was $253.491B...
`;

describe("parseAnySearchText", () => {
  it("解析 markdown 结果块为 SearchResult[]", () => {
    const out = parseAnySearchText(MD);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      title: "NVIDIA Announces Financial Results",
      url: "https://investor.nvidia.com/news/x.aspx",
      provider: "anysearch",
      sourceType: "web",
      domain: "investor.nvidia.com",
    });
    expect(out[0].snippet).toContain("Record revenue");
  });
  it("空/不匹配文本 → []", () => {
    expect(parseAnySearchText("nothing here")).toEqual([]);
  });
});

describe("AnySearchProvider.search", () => {
  it("POST JSON-RPC tools/call name=search，Bearer 头，解析 content[0].text", async () => {
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.anysearch.com/mcp");
      const h = init!.headers as Record<string, string>;
      expect(h.Authorization).toBe("Bearer ak");
      expect(h.Accept).toContain("application/json");
      const body = JSON.parse(String(init!.body));
      expect(body.method).toBe("tools/call");
      expect(body.params.name).toBe("search");
      expect(body.params.arguments).toEqual({ query: "NVIDIA revenue", max_results: 4 });
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: MD }] } }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }) as typeof globalThis.fetch;
    const p = new AnySearchProvider("ak", fetchFn);
    const out = await p.search("NVIDIA revenue", { maxResults: 4 });
    expect(out).toHaveLength(2);
  });
  it("非 2xx 抛错", async () => {
    const p = new AnySearchProvider("ak", (async () => new Response("x", { status: 500 })) as typeof globalThis.fetch);
    await expect(p.search("q")).rejects.toThrow(/anysearch 500/);
  });
  it("SSE 形式响应（data: 行）也能解析", async () => {
    const sse = `data: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: MD }] } })}\n\n`;
    const p = new AnySearchProvider("ak", (async () => new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } })) as typeof globalThis.fetch);
    const out = await p.search("q");
    expect(out).toHaveLength(2);
  });
  it("SSE 多事件：跳过 progress 通知，取最后含 result 的事件", async () => {
    const progress = JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress", params: { p: 1 } });
    const final = JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: MD }] } });
    const sse = `event: message\ndata: ${progress}\n\n: keepalive\n\nevent: message\ndata: ${final}\n\n`;
    const p = new AnySearchProvider("ak", (async () => new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } })) as typeof globalThis.fetch);
    const out = await p.search("q");
    expect(out).toHaveLength(2);
  });
  it("JSON-RPC error 对象 → 抛错（可诊断，而非静默空结果）", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32001, message: "invalid api key" } });
    const p = new AnySearchProvider("ak", (async () => new Response(body, { status: 200, headers: { "Content-Type": "application/json" } })) as typeof globalThis.fetch);
    await expect(p.search("q")).rejects.toThrow(/anysearch rpc/);
  });
  it("格式漂移：非空文本但无匹配块 → [] 且 console.warn", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseAnySearchText("## Totally different format\nsome text")).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it("max_results 超过 AnySearch 上限 10 时被钳制", async () => {
    const fetchFn = (async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init!.body));
      expect(body.params.arguments.max_results).toBe(10);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "" }] } }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof globalThis.fetch;
    const p = new AnySearchProvider("ak", fetchFn);
    await p.search("q", { maxResults: 25 });
  });
});
