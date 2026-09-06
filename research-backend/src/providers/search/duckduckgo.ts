// DuckDuckGo 免密钥搜索源（HTML 端点解析）。结果链接被 //duckduckgo.com/l/?uddg= 包装，需解码。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";

type FetchFn = typeof globalThis.fetch;

export function decodeUddg(href: string): string {
  const m = href.match(/[?&]uddg=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : href;
}

const A_RE = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
const SNIP_RE = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

const stripTags = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();

export function parseDdgHtml(html: string): SearchResult[] {
  const anchors = [...html.matchAll(A_RE)];
  const snippets = [...html.matchAll(SNIP_RE)].map((m) => stripTags(m[1]));
  return anchors.map((m, i) => {
    const url = decodeUddg(m[1]);
    return {
      title: stripTags(m[2]),
      url,
      snippet: snippets[i] ?? "",
      sourceType: "web" as const,
      domain: hostnameOf(url),
      provider: "duckduckgo",
    };
  });
}

export class DuckDuckGoProvider implements SearchProvider {
  name = "duckduckgo";

  constructor(private fetchFn: FetchFn = globalThis.fetch) {}

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    const res = await this.fetchFn(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      redirect: "error",
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`duckduckgo ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return parseDdgHtml(await res.text()).slice(0, opts?.maxResults ?? 5);
  }
}
