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
