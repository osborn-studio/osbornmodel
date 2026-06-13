export interface Citation {
  title: string;
  url: string;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface GenerateRequest {
  system?: string;
  prompt: string;
  maxTokens?: number;
}

export interface LlmProvider {
  name: string;
  generate(req: GenerateRequest): Promise<string>;
  /** 仅 anthropic 原生支持；其他 provider 由搜索适配层 + generate 组合 */
  generateWithSearch?(req: GenerateRequest): Promise<{ text: string; citations: Citation[] }>;
}

export interface SearchProvider {
  name: string;
  search(query: string, opts?: { maxResults?: number }): Promise<SearchResult[]>;
}
