import type { Citation, GenerateRequest, LlmProvider, SearchProvider, SearchResult } from "./types";

export interface MockRule {
  match: string | RegExp;
  reply: string;
  fail?: boolean;
}

export class MockLlm implements LlmProvider {
  name = "mock";
  calls: GenerateRequest[] = [];

  constructor(private rules: MockRule[] = [], private fallback = "（mock 回复）") {}

  private pick(req: GenerateRequest): string {
    const hay = `${req.system ?? ""}\n${req.prompt}`;
    for (const r of this.rules) {
      const hit = typeof r.match === "string" ? hay.includes(r.match) : r.match.test(hay);
      if (hit) {
        if (r.fail) throw new Error(`mock 故障: ${String(r.match)}`);
        return r.reply;
      }
    }
    return this.fallback;
  }

  async generate(req: GenerateRequest): Promise<string> {
    this.calls.push(req);
    return this.pick(req);
  }

  async generateWithSearch(req: GenerateRequest): Promise<{ text: string; citations: Citation[] }> {
    this.calls.push(req);
    return { text: this.pick(req), citations: [{ title: "mock 来源", url: "https://example.com/mock" }] };
  }
}

export class MockSearch implements SearchProvider {
  name = "mock";
  constructor(
    private results: SearchResult[] = [{ title: "示例结果", url: "https://example.com/a", snippet: "示例摘要" }],
  ) {}

  async search(_query?: string, _opts?: { maxResults?: number }): Promise<SearchResult[]> {
    return this.results;
  }
}
