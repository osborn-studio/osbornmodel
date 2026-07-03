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
  it("count 超过 Brave 上限 20 时被钳制", async () => {
    const fetchFn = (async (url: unknown) => {
      expect(String(url)).toContain("count=20");
      return jsonRes({ web: { results: [] } });
    }) as typeof globalThis.fetch;
    const p = new BraveSearchProvider("sk", "", fetchFn);
    await p.searchWeb("q", 25);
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

describe("BraveSearchProvider HTML 清洗", () => {
  it("snippet/title 中的 HTML 标签与实体被清洗为纯文本", async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ web: { results: [
      { title: "NVIDIA <strong>Corp</strong> &amp; Partners", url: "https://a.com/x", description: "Revenue &#39;up&#39; <em>85%</em> &quot;record&quot; &lt;beat&gt;" },
    ] } }), { status: 200, headers: { "Content-Type": "application/json" } })) as typeof globalThis.fetch;
    const p = new BraveSearchProvider("sk", "", fetchFn);
    const out = await p.searchWeb("q", 3);
    expect(out[0].title).toBe("NVIDIA Corp & Partners");
    expect(out[0].snippet).toBe(`Revenue 'up' 85% "record" <beat>`);
  });
});

describe("BraveSearchProvider.searchContext", () => {
  it("summary=1 握手 → summarizer/search（answer key）→ 汇总为 context 结果 + 附 web 结果", async () => {
    const calls: string[] = [];
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("/web/search")) {
        expect(u).toContain("summary=1");
        expect((init!.headers as Record<string, string>)["X-Subscription-Token"]).toBe("sk");
        return jsonRes({ summarizer: { key: "SKEY" }, web: { results: [{ title: "W", url: "https://w.com/1", description: "wd" }] } });
      }
      expect(u).toContain("/summarizer/search");
      expect(u).toContain("key=SKEY");
      expect((init!.headers as Record<string, string>)["X-Subscription-Token"]).toBe("ak");
      return jsonRes({ summary: [{ type: "token", data: "AI 摘要正文。" }] });
    }) as typeof globalThis.fetch;

    const p = new BraveSearchProvider("sk", "ak", fetchFn);
    const out = await p.searchContext("宁德时代 研究", 4);
    expect(out[0]).toMatchObject({ sourceType: "context", provider: "brave-context" });
    expect(out[0].snippet).toContain("AI 摘要正文");
    expect(out[1]).toMatchObject({ title: "W", provider: "brave-web" });
    expect(calls).toHaveLength(2);
  });

  it("无 summarizer key（或无 answer key）→ 降级为纯 web 结果", async () => {
    let calls = 0;
    const fetchFn = (async () => {
      calls++;
      return jsonRes({ web: { results: [{ title: "W", url: "https://w.com/1", description: "wd" }] } });
    }) as typeof globalThis.fetch;
    const p = new BraveSearchProvider("sk", "", fetchFn);
    const out = await p.searchContext("q", 4);
    expect(out).toHaveLength(1);
    expect(out[0].provider).toBe("brave-web");
    expect(calls).toBe(1);
  });

  it("summarizer 请求 500 → 捕获并降级为纯 web 结果（不抛错）", async () => {
    let calls = 0;
    const fetchFn = (async (url: unknown) => {
      calls++;
      if (String(url).includes("/web/search")) {
        return jsonRes({ summarizer: { key: "SKEY" }, web: { results: [{ title: "W", url: "https://w.com/1", description: "wd" }] } });
      }
      return new Response("boom", { status: 500 });
    }) as typeof globalThis.fetch;
    const p = new BraveSearchProvider("sk", "ak", fetchFn);
    const out = await p.searchContext("q", 4);
    expect(out).toHaveLength(1);
    expect(out[0].provider).toBe("brave-web");
    expect(calls).toBe(2);
  });
});
