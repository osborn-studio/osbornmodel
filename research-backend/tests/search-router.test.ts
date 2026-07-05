import { describe, expect, it, vi } from "vitest";
import { SearchRouter } from "../src/providers/search/router";
import type { SearchProvider, SearchResult } from "../src/providers/types";
import { BraveSearchProvider } from "../src/providers/search/brave";

const r = (url: string, extra: Partial<SearchResult> = {}): SearchResult => ({ title: url, url, snippet: "", ...extra });

/** 造一个可编程的 Brave 假体：按模式记录调用并返回预设。 */
function fakeBrave(impl: Partial<Record<"web" | "news" | "context", () => Promise<SearchResult[]>>>, calls: string[]) {
  const b = Object.create(BraveSearchProvider.prototype) as BraveSearchProvider;
  (b as unknown as { searchWeb: unknown }).searchWeb = async () => { calls.push("web"); return impl.web ? impl.web() : []; };
  (b as unknown as { searchNews: unknown }).searchNews = async () => { calls.push("news"); return impl.news ? impl.news() : []; };
  (b as unknown as { searchContext: unknown }).searchContext = async () => { calls.push("context"); return impl.context ? impl.context() : []; };
  return b;
}
const fakeAny = (results: SearchResult[], calls: string[], fail = false): SearchProvider => ({
  name: "anysearch",
  async search() { calls.push("anysearch"); if (fail) throw new Error("down"); return results; },
});

describe("SearchRouter 链路", () => {
  it("news intent：Brave News 优先", async () => {
    const calls: string[] = [];
    const router = new SearchRouter({ brave: fakeBrave({ news: async () => [r("https://n.com/1", { sourceType: "news" })] }, calls) });
    const out = await router.search("宁德时代 最新新闻");
    expect(calls).toEqual(["news"]);
    expect(out[0].sourceType).toBe("news");
  });

  it("news 为空 → 落到 web；web 抛错 → 落到 anysearch", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ news: async () => [], web: async () => { throw new Error("brave down"); } }, calls);
    const router = new SearchRouter({ brave, anysearch: fakeAny([r("https://a.com/1")], calls) });
    const out = await router.search("特斯拉 最新动态");
    expect(calls).toEqual(["news", "web", "anysearch"]);
    expect(out).toHaveLength(1);
  });

  it("authoritative intent：结果过权威重排（sec.gov 浮顶）", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ web: async () => [r("https://blog.com/a"), r("https://sec.gov/10k")] }, calls);
    const router = new SearchRouter({ brave });
    const out = await router.search("Apple 10-K filing");
    expect(calls).toEqual(["web"]);
    expect(out[0].domain).toBe("sec.gov");
    expect(out[0].sourceType).toBe("authoritative");
  });

  it("显式 intent 覆盖自动分类；context 走 searchContext", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ context: async () => [r("https://search.brave.com/", { sourceType: "context" })] }, calls);
    const router = new SearchRouter({ brave });
    const out = await router.search("随便什么", { intent: "context" });
    expect(calls).toEqual(["context"]);
    expect(out[0].sourceType).toBe("context");
  });

  it("context intent：AI 摘要固定置顶，不被权威重排挤下", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({
      context: async () => [
        r("https://search.brave.com/", { sourceType: "context", provider: "brave-context" }),
        r("https://sec.gov/10k"),
        r("https://blog.com/a"),
      ],
    }, calls);
    const out = await new SearchRouter({ brave }).search("q", { intent: "context" });
    expect(out[0].sourceType).toBe("context");           // 摘要仍在第一位
    expect(out[1].domain).toBe("sec.gov");               // 其余部分正常权威浮顶
    expect(out[1].sourceType).toBe("authoritative");
  });

  it("去重 + maxResults 截断（默认 6）", async () => {
    const calls: string[] = [];
    const many = Array.from({ length: 10 }, (_, i) => r(`https://x.com/${i % 8}`)); // 8 唯一
    const brave = fakeBrave({ web: async () => many }, calls);
    const out = await new SearchRouter({ brave }).search("宏观 经济");
    expect(out).toHaveLength(6);
  });

  it("全链空 → []（不抛错，skill 降级为 LLM-only）", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({}, calls);
    const router = new SearchRouter({ brave, anysearch: fakeAny([], calls, true) });
    expect(await router.search("nothing")).toEqual([]);
  });

  it("authoritative 链第一步使用加权提示查询，回退步保留原查询", async () => {
    const seen: string[] = [];
    const b = Object.create(BraveSearchProvider.prototype) as BraveSearchProvider;
    (b as unknown as { searchWeb: unknown }).searchWeb = async (q: string) => { seen.push(q); return seen.length === 1 ? [] : [r("https://x.com/1")]; };
    (b as unknown as { searchNews: unknown }).searchNews = async () => [];
    (b as unknown as { searchContext: unknown }).searchContext = async () => [];
    const out = await new SearchRouter({ brave: b }).search("Apple 10-K filing");
    expect(seen).toHaveLength(2);
    expect(seen[0]).toContain("Apple 10-K filing");
    expect(seen[0]).toMatch(/年报|公告|annual report|filing/);
    expect(seen[0].length).toBeGreaterThan("Apple 10-K filing".length); // 确有追加
    expect(seen[1]).toBe("Apple 10-K filing");                          // 回退用原查询
    expect(out).toHaveLength(1);
  });

  it("全链无结果时输出一次 console.warn（含 intent 与链路）", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls: string[] = [];
    const brave = fakeBrave({}, calls);
    await new SearchRouter({ brave }).search("nothing at all");
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  // v2b：authoritative 链首步改为直连权威源（EDGAR/cninfo），按查询语言选择；下游仍保留 webHinted/web 兜底。
  const fakeDirect = (name: string, results: SearchResult[], calls: string[], fail = false): SearchProvider => ({
    name,
    async search() { calls.push(name); if (fail) throw new Error("down"); return results; },
  });

  it("CJK authoritative 查询：cninfo 优先于 webHinted/web", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({}, calls);
    const cninfo = fakeDirect("cninfo", [r("https://static.cninfo.com.cn/x.pdf", { sourceType: "authoritative", provider: "cninfo" })], calls);
    const edgar = fakeDirect("edgar", [r("https://sec.gov/never")], calls);
    const out = await new SearchRouter({ brave, edgar, cninfo }).search("宁德时代 公告");
    expect(calls).toEqual(["cninfo"]);
    expect(out[0].provider).toBe("cninfo");
  });

  it("EN authoritative 查询：edgar 优先于 webHinted/web", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({}, calls);
    const edgar = fakeDirect("edgar", [r("https://sec.gov/tsla-10k", { sourceType: "authoritative", provider: "edgar" })], calls);
    const cninfo = fakeDirect("cninfo", [r("https://static.cninfo.com.cn/never")], calls);
    const out = await new SearchRouter({ brave, edgar, cninfo }).search("Tesla 10-K filing");
    expect(calls).toEqual(["edgar"]);
    expect(out[0].provider).toBe("edgar");
  });

  it("直连源抛错 → 落到 webHinted → web", async () => {
    const seen: string[] = [];
    const calls: string[] = [];
    const b = Object.create(BraveSearchProvider.prototype) as BraveSearchProvider;
    (b as unknown as { searchWeb: unknown }).searchWeb = async (q: string) => { seen.push(q); calls.push("web"); return seen.length === 1 ? [] : [r("https://x.com/1")]; };
    (b as unknown as { searchNews: unknown }).searchNews = async () => [];
    (b as unknown as { searchContext: unknown }).searchContext = async () => [];
    const edgar = fakeDirect("edgar", [], calls, true);
    const out = await new SearchRouter({ brave: b, edgar }).search("Apple 10-K filing");
    expect(calls).toEqual(["edgar", "web", "web"]); // edgar 抛错 → webHinted(空) → web(回退原查询)
    expect(out).toHaveLength(1);
  });

  it("直连源返回空 → 落到 webHinted → web", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ web: async () => [r("https://x.com/1")] }, calls);
    const cninfo = fakeDirect("cninfo", [], calls);
    const out = await new SearchRouter({ brave, cninfo }).search("宁德时代 财报");
    expect(calls[0]).toBe("cninfo");
    expect(calls).toContain("web");
    expect(out).toHaveLength(1);
  });

  it("未注入 edgar/cninfo 时（可选依赖）：authoritative 链直接走 webHinted/web，行为与 v2a 一致", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ web: async () => [r("https://blog.com/a"), r("https://sec.gov/10k")] }, calls);
    const out = await new SearchRouter({ brave }).search("Apple 10-K filing");
    expect(calls).toEqual(["web"]);
    expect(out[0].domain).toBe("sec.gov");
  });

  // v2c：本地研究沉淀库作为最后一道兜底 + 实时源写入回调
  it("所有实时源皆空 → store 步兜底出结果（不触发全链无结果告警）", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls: string[] = [];
    const brave = fakeBrave({}, calls);
    const store = fakeDirect("research-store", [r("https://cached.com/1", { provider: "research-store" })], calls);
    const out = await new SearchRouter({ brave, store }).search("宁德时代 财报");
    expect(calls).toContain("research-store");
    expect(out).toHaveLength(1);
    expect(out[0].provider).toBe("research-store");
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("实时源命中 → sink 被调用一次（携带 query 与最终结果）；store 不被查询", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ web: async () => [r("https://x.com/1")] }, calls);
    const store = fakeDirect("research-store", [r("https://cached.com/1")], calls);
    const sink = vi.fn();
    const out = await new SearchRouter({ brave, store, sink }).search("宏观 经济");
    expect(calls).not.toContain("research-store");
    expect(sink).toHaveBeenCalledOnce();
    expect(sink).toHaveBeenCalledWith("宏观 经济", out);
  });

  it("store 兜底命中的结果不触发 sink（避免自我摄入循环）", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({}, calls);
    const store = fakeDirect("research-store", [r("https://cached.com/1", { provider: "research-store" })], calls);
    const sink = vi.fn();
    await new SearchRouter({ brave, store, sink }).search("宁德时代 财报");
    expect(sink).not.toHaveBeenCalled();
  });

  // Sub-project C Task 2：DuckDuckGo 作为每条链的最后兜底（anysearch 之后、store 之前）
  it("DDG 作为每条链的最后兜底（在 anysearch 之后、store 之前）", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ web: async () => [] }, calls);
    const ddg = fakeDirect("duckduckgo", [r("https://d.com/1")], calls);
    const out = await new SearchRouter({ brave, ddg }).search("宏观 经济");
    expect(calls).toContain("duckduckgo");
    expect(out).toHaveLength(1);
  });

  it("DDG 排在 anysearch 之后：anysearch 有结果时不调用 ddg", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ web: async () => [] }, calls);
    const anysearch = fakeAny([r("https://a.com/1")], calls);
    const ddg = fakeDirect("duckduckgo", [r("https://d.com/1")], calls);
    const out = await new SearchRouter({ brave, anysearch, ddg }).search("宏观 经济");
    expect(calls).not.toContain("duckduckgo");
    expect(out[0].url).toBe("https://a.com/1");
  });

  it("DDG 排在 store 之前：DDG 有结果时不查询 store", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ web: async () => [] }, calls);
    const ddg = fakeDirect("duckduckgo", [r("https://d.com/1")], calls);
    const store = fakeDirect("research-store", [r("https://cached.com/1")], calls);
    const out = await new SearchRouter({ brave, ddg, store }).search("宏观 经济");
    expect(calls).toContain("duckduckgo");
    expect(calls).not.toContain("research-store");
    expect(out[0].url).toBe("https://d.com/1");
  });

  it("news/authoritative/context 链均以 DDG 兜底", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ news: async () => [], web: async () => [], context: async () => [] }, calls);
    const ddg = fakeDirect("duckduckgo", [r("https://d.com/1")], calls);
    await new SearchRouter({ brave, ddg }).search("q", { intent: "news" });
    await new SearchRouter({ brave, ddg }).search("q", { intent: "authoritative" });
    await new SearchRouter({ brave, ddg }).search("q", { intent: "context" });
    expect(calls.filter((c) => c === "duckduckgo")).toHaveLength(3);
  });
});
