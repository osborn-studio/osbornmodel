import { describe, expect, it } from "vitest";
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
});
