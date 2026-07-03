import { describe, expect, it } from "vitest";
import { BraveSearchProvider } from "../src/providers/search/brave";

type FetchFn = typeof globalThis.fetch;
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("BraveSearchProvider.searchWeb", () => {
  it("请求 web/search 带 token，映射 title/url/snippet/date/domain/provider", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      const u = String(url);
      expect(u).toContain("api.search.brave.com/res/v1/web/search");
      expect(u).toContain("q=NVIDIA");
      expect(u).toContain("count=3");
      expect((init!.headers as Record<string, string>)["X-Subscription-Token"]).toBe("sk");
      return jsonRes({ web: { results: [
        { title: "T1", url: "https://www.sec.gov/a", description: "D1", page_age: "2026-07-01" },
        { title: "T2", url: "https://b.com/x", description: "D2" },
      ] } });
    };
    const p = new BraveSearchProvider("sk", "ak", fetchFn);
    const out = await p.searchWeb("NVIDIA", 3);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      title: "T1", url: "https://www.sec.gov/a", snippet: "D1",
      date: "2026-07-01", domain: "sec.gov", provider: "brave-web", sourceType: "web",
    });
  });
  it("非 2xx 抛错", async () => {
    const p = new BraveSearchProvider("sk", "", async () => new Response("nope", { status: 429 }));
    await expect(p.searchWeb("q", 3)).rejects.toThrow(/brave-web 429/);
  });
});

describe("BraveSearchProvider.searchNews", () => {
  it("请求 news/search，sourceType=news", async () => {
    const fetchFn: FetchFn = async (url) => {
      expect(String(url)).toContain("/res/v1/news/search");
      return jsonRes({ results: [{ title: "N", url: "https://n.com/1", description: "nd", age: "2 hours ago" }] });
    };
    const p = new BraveSearchProvider("sk", "", fetchFn);
    const out = await p.searchNews("宁德时代", 5);
    expect(out[0]).toMatchObject({ title: "N", snippet: "nd", sourceType: "news", provider: "brave-news", date: "2 hours ago" });
  });
});

describe("SearchProvider 合同", () => {
  it("search() 默认走 web 模式", async () => {
    const fetchFn: FetchFn = async (url) => {
      expect(String(url)).toContain("/web/search");
      return jsonRes({ web: { results: [] } });
    };
    const p = new BraveSearchProvider("sk", "", fetchFn);
    expect(await p.search("q")).toEqual([]);
  });
});

describe("BraveSearchProvider.searchContext", () => {
  const jsonRes2 = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

  it("summary=1 握手 → summarizer/search（answer key）→ 汇总为 context 结果 + 附 web 结果", async () => {
    const calls: string[] = [];
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("/web/search")) {
        expect(u).toContain("summary=1");
        expect((init!.headers as Record<string, string>)["X-Subscription-Token"]).toBe("sk");
        return jsonRes2({ summarizer: { key: "SKEY" }, web: { results: [{ title: "W", url: "https://w.com/1", description: "wd" }] } });
      }
      expect(u).toContain("/summarizer/search");
      expect(u).toContain("key=SKEY");
      expect((init!.headers as Record<string, string>)["X-Subscription-Token"]).toBe("ak");
      return jsonRes2({ summary: [{ type: "token", data: "AI 摘要正文。" }] });
    }) as typeof globalThis.fetch;

    const p = new BraveSearchProvider("sk", "ak", fetchFn);
    const out = await p.searchContext("宁德时代 研究", 4);
    expect(out[0]).toMatchObject({ sourceType: "context", provider: "brave-context" });
    expect(out[0].snippet).toContain("AI 摘要正文");
    expect(out[1]).toMatchObject({ title: "W", provider: "brave-web" });
    expect(calls).toHaveLength(2);
  });

  it("无 summarizer key（或无 answer key）→ 降级为纯 web 结果", async () => {
    const fetchFn = (async () =>
      jsonRes2({ web: { results: [{ title: "W", url: "https://w.com/1", description: "wd" }] } })) as typeof globalThis.fetch;
    const p = new BraveSearchProvider("sk", "", fetchFn);
    const out = await p.searchContext("q", 4);
    expect(out).toHaveLength(1);
    expect(out[0].provider).toBe("brave-web");
  });
});
