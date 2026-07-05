import type { ProviderConfig } from "../config";
import { AnthropicProvider } from "./anthropic";
import { MockLlm, MockSearch } from "./mock";
import { OpenAICompatProvider } from "./openai-compat";
import { AnySearchProvider } from "./search/anysearch";
import { BraveSearchProvider } from "./search/brave";
import { CninfoProvider } from "./search/cninfo";
import { DuckDuckGoProvider } from "./search/duckduckgo";
import { EdgarProvider } from "./search/edgar";
import { SearchRouter } from "./search/router";
import { TavilyProvider } from "./tavily";
import type { LlmProvider, SearchProvider, SearchResult } from "./types";

export function buildLlm(p: ProviderConfig): LlmProvider {
  switch (p.provider) {
    case "mock":
      return new MockLlm();
    case "anthropic":
      return new AnthropicProvider(p.apiKey, p.model, p.baseUrl);
    case "openai-compat":
      return new OpenAICompatProvider(p.apiKey, p.model, p.baseUrl);
    default:
      throw new Error(`未知 LLM provider: ${p.provider}`);
  }
}

export function buildSearch(
  s: {
    provider: string; apiKey: string;
    braveSearchKey?: string; braveAnswerKey?: string; anysearchKey?: string;
  },
  extras?: { store?: SearchProvider; sink?: (q: string, r: SearchResult[]) => void },
): SearchProvider | undefined {
  switch (s.provider) {
    case "none":
      return undefined;
    case "mock":
      return new MockSearch();
    case "tavily":
      return new TavilyProvider(s.apiKey);
    case "router": {
      if (!s.braveSearchKey) throw new Error("SEARCH_PROVIDER=router 需要 BRAVE_SEARCH_API_KEY");
      const brave = new BraveSearchProvider(s.braveSearchKey, s.braveAnswerKey ?? "");
      const anysearch = s.anysearchKey ? new AnySearchProvider(s.anysearchKey) : undefined;
      // 直连权威源无需 key（免费公开接口），始终构建并接入权威链。
      const edgar = new EdgarProvider();
      const cninfo = new CninfoProvider();
      // Sub-project C：DuckDuckGo 免密钥兜底，始终构建并接入每条链（anysearch 之后、store 之前）。
      const ddg = new DuckDuckGoProvider();
      // v2c：本地研究沉淀库作为最后一道兜底 + 实时源写入回调（extras 缺省时行为与 v2b 一致）。
      return new SearchRouter({ brave, anysearch, edgar, cninfo, ddg, store: extras?.store, sink: extras?.sink });
    }
    default:
      throw new Error(`未知搜索 provider: ${s.provider}`);
  }
}
