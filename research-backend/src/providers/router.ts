import type { ProviderConfig } from "../config";
import { AnthropicProvider } from "./anthropic";
import { MockLlm, MockSearch } from "./mock";
import { OpenAICompatProvider } from "./openai-compat";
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

export function buildSearch(s: { provider: string; apiKey: string }): SearchProvider | undefined {
  switch (s.provider) {
    case "none":
      return undefined;
    case "mock":
      return new MockSearch();
    case "tavily":
      return new TavilyProvider(s.apiKey);
    default:
      throw new Error(`未知搜索 provider: ${s.provider}`);
  }
}
