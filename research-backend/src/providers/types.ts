export interface Citation {
  title: string;
  url: string;
}

export type SearchIntent = "news" | "authoritative" | "context" | "general";

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  /** 结果分类：权威源/新闻/普通网页/模型上下文（router 填充，旧 provider 可不填） */
  sourceType?: "authoritative" | "news" | "web" | "context";
  /** 来源发布/抓取日期（源提供时才有） */
  date?: string;
  /** 结果域名，如 "sec.gov" */
  domain?: string;
  /** 产出该结果的 provider，如 "brave-web" */
  provider?: string;
}

export interface SearchOpts {
  maxResults?: number;
  /** 路由意图提示；缺省时 router 自动分类 */
  intent?: SearchIntent;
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
  search(query: string, opts?: SearchOpts): Promise<SearchResult[]>;
}
