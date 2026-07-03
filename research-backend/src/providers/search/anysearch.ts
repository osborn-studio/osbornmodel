// AnySearch 备用通道：MCP JSON-RPC 2.0（tools/call name="search"）。
// 响应为 markdown 文本（### N. Title / **URL**: ... / snippet 行），此处解析回结构化结果。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";

type FetchFn = typeof globalThis.fetch;

const BLOCK_RE = /###\s*\d+\.\s*(.+)\n-\s*\*\*URL\*\*:\s*(\S+)\n-?\s*([\s\S]*?)(?=\n###\s*\d+\.|\s*$)/g;

export function parseAnySearchText(text: string): SearchResult[] {
  const out: SearchResult[] = [];
  for (const m of text.matchAll(BLOCK_RE)) {
    const [, title, url, snippet] = m;
    out.push({
      title: title.trim(),
      url,
      snippet: snippet.trim(),
      sourceType: "web",
      domain: hostnameOf(url),
      provider: "anysearch",
    });
  }
  return out;
}

export class AnySearchProvider implements SearchProvider {
  name = "anysearch";

  constructor(
    private apiKey: string,
    private fetchFn: FetchFn = globalThis.fetch,
    private endpoint = "https://api.anysearch.com/mcp",
  ) {}

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    const res = await this.fetchFn(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "search", arguments: { query, max_results: opts?.maxResults ?? 5 } },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`anysearch ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const raw = await res.text();
    // 服务端可能按 SSE 返回（data: 行）；两种都容忍。
    const jsonText = raw.trimStart().startsWith("data:")
      ? raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("")
      : raw;
    const data = JSON.parse(jsonText) as { result?: { content?: Array<{ text?: string }> } };
    return parseAnySearchText(data.result?.content?.[0]?.text ?? "");
  }
}
