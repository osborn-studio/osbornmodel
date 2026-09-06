import type { SearchProvider, SearchResult } from "./types";

type FetchFn = typeof globalThis.fetch;

export class TavilyProvider implements SearchProvider {
  name = "tavily";

  constructor(private apiKey: string, private fetchFn: FetchFn = globalThis.fetch) {}

  async search(query: string, opts?: { maxResults?: number }): Promise<SearchResult[]> {
    const res = await this.fetchFn("https://api.tavily.com/search", {
      method: "POST", redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ query, max_results: opts?.maxResults ?? 5, search_depth: "basic" }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`tavily ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { results?: Array<{ title?: string; url: string; content?: string }> };
    return (data.results ?? []).map((r) => ({ title: r.title ?? r.url, url: r.url, snippet: r.content ?? "" }));
  }
}
