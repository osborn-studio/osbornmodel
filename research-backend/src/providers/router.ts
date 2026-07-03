import type { ProviderConfig } from "../config";
import { AnthropicProvider } from "./anthropic";
import { MockLlm, MockSearch } from "./mock";
import { OpenAICompatProvider } from "./openai-compat";
import { AnySearchProvider } from "./search/anysearch";
import { BraveSearchProvider } from "./search/brave";
import { CninfoProvider } from "./search/cninfo";
import { EdgarProvider } from "./search/edgar";
import { SearchRouter } from "./search/router";
import { TavilyProvider } from "./tavily";
import type { LlmProvider, SearchProvider } from "./types";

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

export function buildSearch(s: {
  provider: string; apiKey: string;
  braveSearchKey?: string; braveAnswerKey?: string; anysearchKey?: string;
}): SearchProvider | undefined {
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
      return new SearchRouter({ brave, anysearch, edgar, cninfo });
    }
    default:
      throw new Error(`未知搜索 provider: ${s.provider}`);
  }
}
