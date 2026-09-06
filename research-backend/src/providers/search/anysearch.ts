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
  if (text.trim().length > 0 && out.length === 0) {
    console.warn("[anysearch] 响应格式未匹配，可能已变更 markdown 结构");
  }
  return out;
}

type RpcMessage = { result?: { content?: Array<{ text?: string }> }; error?: unknown };

function selectRpcMessage(messages: RpcMessage[]): RpcMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].result !== undefined) return messages[i];
  }
  return messages.at(-1);
}

function throwIfRpcError(data: RpcMessage | undefined): void {
  if (data?.error !== undefined) {
    throw new Error(`anysearch rpc: ${JSON.stringify(data.error).slice(0, 300)}`);
  }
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
      redirect: "error",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        // AnySearch API 上限 10，超出需钳制，否则请求会被拒绝
        params: { name: "search", arguments: { query, max_results: Math.min(opts?.maxResults ?? 5, 10) } },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`anysearch ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const raw = await res.text();
    const isSse = res.headers.get("content-type")?.includes("text/event-stream") ?? false;
    let data: RpcMessage | undefined;
    if (isSse) {
      // SSE：按空行切分事件，每个事件的 data: 行以 "\n" 拼接后独立 JSON.parse；
      // 跳过解析失败的事件（如 event:/:comment 元数据），取最后一个含 result 的事件
      // （MCP 服务端可能先发 progress 通知）。
      const messages: RpcMessage[] = [];
      for (const block of raw.split(/\n\n+/)) {
        const dataLines = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
        if (dataLines.length === 0) continue;
        try {
          messages.push(JSON.parse(dataLines.join("\n")) as RpcMessage);
        } catch {
          // 跳过无法解析的事件
        }
      }
      data = selectRpcMessage(messages);
    } else {
      data = JSON.parse(raw) as RpcMessage;
    }
    throwIfRpcError(data);
    return parseAnySearchText(data?.result?.content?.[0]?.text ?? "");
  }
}
