import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const base = { BACKEND_API_KEY: "k", PRIMARY_PROVIDER: "mock", VERIFIER_PROVIDER: "mock", SEARCH_PROVIDER: "mock" };

describe("loadConfig", () => {
  it("缺 BACKEND_API_KEY 时抛错", () => {
    expect(() => loadConfig({})).toThrow(/BACKEND_API_KEY/);
  });
  it("默认值正确", () => {
    const c = loadConfig({ ...base });
    expect(c.port).toBe(8990);
    expect(c.jobTimeoutMs).toBe(1800000);
    expect(c.dbPath).toBe("./data/research.db");
    expect(c.primary.provider).toBe("mock");
  });
  it("非 mock provider 缺 key 时抛错", () => {
    expect(() => loadConfig({ ...base, PRIMARY_PROVIDER: "anthropic" })).toThrow(/PRIMARY_API_KEY/);
    expect(() => loadConfig({ ...base, SEARCH_PROVIDER: "tavily" })).toThrow(/SEARCH_API_KEY/);
  });
  it("读取自定义值", () => {
    const c = loadConfig({ ...base, PORT: "9001", PRIMARY_PROVIDER: "openai-compat", PRIMARY_API_KEY: "x", PRIMARY_BASE_URL: "https://api.deepseek.com", PRIMARY_MODEL: "deepseek-chat" });
    expect(c.port).toBe(9001);
    expect(c.primary).toEqual({ provider: "openai-compat", apiKey: "x", baseUrl: "https://api.deepseek.com", model: "deepseek-chat" });
  });
  it("router provider 读取 Brave/AnySearch keys", () => {
    const c = loadConfig({
      ...base, SEARCH_PROVIDER: "router",
      BRAVE_SEARCH_API_KEY: "bs", BRAVE_ANSWER_API_KEY: "ba", ANYSEARCH_API_KEY: "as",
    });
    expect(c.search).toMatchObject({
      provider: "router", braveSearchKey: "bs", braveAnswerKey: "ba", anysearchKey: "as",
    });
  });
  it("router 需要 BRAVE_SEARCH_API_KEY", () => {
    expect(() => loadConfig({ ...base, SEARCH_PROVIDER: "router" })).toThrow(/BRAVE_SEARCH_API_KEY/);
  });
  it("router 的 answer/anysearch key 可缺省（降级链容忍）", () => {
    const c = loadConfig({ ...base, SEARCH_PROVIDER: "router", BRAVE_SEARCH_API_KEY: "bs" });
    expect(c.search.braveAnswerKey).toBe("");
    expect(c.search.anysearchKey).toBe("");
  });

  // 代码级 Brave-first 默认（owner 决策 2026-07-14）：SEARCH_PROVIDER 缺省时按 key 自动解析。
  describe("SEARCH_PROVIDER 缺省时的代码级默认", () => {
    const noSp = { BACKEND_API_KEY: "k", PRIMARY_PROVIDER: "mock", VERIFIER_PROVIDER: "mock" };
    it("有 BRAVE_SEARCH_API_KEY ⇒ 自动 router（Brave-first）", () => {
      const c = loadConfig({ ...noSp, BRAVE_SEARCH_API_KEY: "bs" });
      expect(c.search.provider).toBe("router");
      expect(c.search.braveSearchKey).toBe("bs");
    });
    it("无 BRAVE 但有 legacy SEARCH_API_KEY ⇒ tavily", () => {
      const c = loadConfig({ ...noSp, SEARCH_API_KEY: "tv" });
      expect(c.search.provider).toBe("tavily");
    });
    it("两者皆无 ⇒ none（与旧行为一致）", () => {
      expect(loadConfig({ ...noSp }).search.provider).toBe("none");
    });
    it("显式 SEARCH_PROVIDER 永远优先于自动解析", () => {
      const c = loadConfig({ ...noSp, SEARCH_PROVIDER: "mock", BRAVE_SEARCH_API_KEY: "bs" });
      expect(c.search.provider).toBe("mock");
    });
  });
});
