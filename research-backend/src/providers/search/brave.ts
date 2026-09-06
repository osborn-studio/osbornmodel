// Brave Search API 源：web / news / context 三模式。
// web/news 用 BRAVE_SEARCH_API_KEY；context（Summarizer 握手）额外用 BRAVE_ANSWER_API_KEY。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";

type FetchFn = typeof globalThis.fetch;
const BASE = "https://api.search.brave.com/res/v1";
const BRAVE_MAX_COUNT = 20;
const clampCount = (count: number): string => String(Math.min(count, BRAVE_MAX_COUNT));

interface BraveWebItem { title?: string; url: string; description?: string; page_age?: string; age?: string }

// Brave 摘要里混着 <strong>/<em> 等高亮标签和 HTML 实体，直接吃进 LLM prompt 是噪声。
// 先去标签、再解码实体（&amp; 放最后解码，避免 "&amp;lt;" 之类的双重转义被过早还原成尖括号）。
function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

export class BraveSearchProvider implements SearchProvider {
  name = "brave";

  constructor(
    private searchKey: string,
    private answerKey: string = "",
    private fetchFn: FetchFn = globalThis.fetch,
  ) {}

  private async get(path: string, params: Record<string, string>, key: string, label: string): Promise<unknown> {
    const qs = new URLSearchParams(params).toString();
    const res = await this.fetchFn(`${BASE}${path}?${qs}`, {
      redirect: "error",
      headers: { Accept: "application/json", "X-Subscription-Token": key },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`${label} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.json();
  }

  private mapItems(items: BraveWebItem[], provider: string, sourceType: SearchResult["sourceType"]): SearchResult[] {
    return items.map((r) => ({
      title: stripHtml(r.title ?? r.url),
      url: r.url,
      snippet: stripHtml(r.description ?? ""),
      sourceType,
      // date 原样透传：Brave 混用 ISO 时间戳与相对时间（"2 days ago"），下游勿按格式解析
      date: r.page_age ?? r.age,
      domain: hostnameOf(r.url),
      provider,
    }));
  }

  async searchWeb(query: string, count: number): Promise<SearchResult[]> {
    const data = (await this.get("/web/search", { q: query, count: clampCount(count) }, this.searchKey, "brave-web")) as {
      web?: { results?: BraveWebItem[] };
    };
    return this.mapItems(data.web?.results ?? [], "brave-web", "web");
  }

  async searchNews(query: string, count: number): Promise<SearchResult[]> {
    const data = (await this.get("/news/search", { q: query, count: clampCount(count) }, this.searchKey, "brave-news")) as {
      results?: BraveWebItem[];
    };
    return this.mapItems(data.results ?? [], "brave-news", "news");
  }

  /** context 模式：web search(summary=1) 换 summarizer key → 拉 AI 摘要；失败/缺 key 降级纯 web。 */
  async searchContext(query: string, count: number): Promise<SearchResult[]> {
    const data = (await this.get(
      "/web/search",
      { q: query, count: clampCount(count), summary: "1" },
      this.searchKey,
      "brave-web",
    )) as { summarizer?: { key?: string }; web?: { results?: BraveWebItem[] } };
    const webResults = this.mapItems(data.web?.results ?? [], "brave-web", "web");
    const skey = data.summarizer?.key;
    if (!skey || !this.answerKey) return webResults;
    try {
      const sum = (await this.get(
        "/summarizer/search",
        { key: skey, entity_info: "1" },
        this.answerKey,
        "brave-context",
      )) as { summary?: Array<{ data?: unknown }> };
      const text = (sum.summary ?? [])
        .map((t) => (typeof t.data === "string" ? t.data : ""))
        .join("")
        .trim();
      if (!text) return webResults;
      const context: SearchResult = {
        title: `Brave AI Summary: ${query}`,
        url: "https://search.brave.com/",
        snippet: text,
        sourceType: "context",
        provider: "brave-context",
      };
      return [context, ...webResults];
    } catch {
      return webResults; // summarizer 失败不阻断
    }
  }

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    return this.searchWeb(query, opts?.maxResults ?? 5);
  }
}
