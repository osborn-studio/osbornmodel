import type { Citation, GenerateRequest, LlmProvider } from "./types";

type FetchFn = typeof globalThis.fetch;

interface ContentBlock {
  type: string;
  text?: string;
  citations?: Array<{ url?: string; title?: string }>;
}

export class AnthropicProvider implements LlmProvider {
  name = "anthropic";

  constructor(
    private apiKey: string,
    private model: string,
    private baseUrl = "https://api.anthropic.com",
    private fetchFn: FetchFn = globalThis.fetch,
  ) {}

  private async call(body: Record<string, unknown>): Promise<{ content?: ContentBlock[] }> {
    const res = await this.fetchFn(`${this.baseUrl}/v1/messages`, {
      method: "POST", redirect: "error",
      headers: { "x-api-key": this.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.json() as Promise<{ content?: ContentBlock[] }>;
  }

  private static collect(data: { content?: ContentBlock[] }): { text: string; citations: Citation[] } {
    const texts: string[] = [];
    const cites: Citation[] = [];
    for (const block of data.content ?? []) {
      if (block.type === "text" && block.text) {
        texts.push(block.text);
        for (const c of block.citations ?? []) {
          if (c.url) cites.push({ title: c.title ?? c.url, url: c.url });
        }
      }
    }
    return { text: texts.join(""), citations: cites };
  }

  async generate(req: GenerateRequest): Promise<string> {
    const data = await this.call({
      model: this.model,
      max_tokens: req.maxTokens ?? 4000,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: "user", content: req.prompt }],
    });
    return AnthropicProvider.collect(data).text;
  }

  async generateWithSearch(req: GenerateRequest): Promise<{ text: string; citations: Citation[] }> {
    const data = await this.call({
      model: this.model,
      max_tokens: req.maxTokens ?? 6000,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: "user", content: req.prompt }],
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 6 }],
    });
    return AnthropicProvider.collect(data);
  }
}
