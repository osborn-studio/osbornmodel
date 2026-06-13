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
});
