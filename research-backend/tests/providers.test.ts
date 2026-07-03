import { describe, expect, it } from "vitest";
import { AnthropicProvider } from "../src/providers/anthropic";
import { OpenAICompatProvider } from "../src/providers/openai-compat";
import { buildLlm, buildSearch } from "../src/providers/router";
import { TavilyProvider } from "../src/providers/tavily";

type FetchFn = typeof globalThis.fetch;
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("AnthropicProvider", () => {
  it("generate 解析文本 blocks", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      expect(String(url)).toContain("/v1/messages");
      const body = JSON.parse(String(init!.body));
      expect(body.model).toBe("claude-sonnet-4-6");
      expect((init!.headers as Record<string, string>)["x-api-key"]).toBe("k");
      return jsonRes({ content: [{ type: "text", text: "你好" }] });
    };
    const p = new AnthropicProvider("k", "claude-sonnet-4-6", undefined, fetchFn);
    expect(await p.generate({ prompt: "hi" })).toBe("你好");
  });
  it("generateWithSearch 收集 url citations 且带 web_search 工具", async () => {
    const fetchFn: FetchFn = async (_url, init) => {
      const body = JSON.parse(String(init!.body));
      expect(body.tools[0].name).toBe("web_search");
      return jsonRes({
        content: [
          { type: "server_tool_use", name: "web_search" },
          { type: "text", text: "结论", citations: [{ url: "https://a", title: "A" }] },
        ],
      });
    };
    const p = new AnthropicProvider("k", "m", undefined, fetchFn);
    const r = await p.generateWithSearch({ prompt: "查" });
    expect(r.text).toBe("结论");
    expect(r.citations).toEqual([{ title: "A", url: "https://a" }]);
  });
  it("非 2xx 抛错", async () => {
    const p = new AnthropicProvider("k", "m", undefined, async () => new Response("err", { status: 500 }));
    await expect(p.generate({ prompt: "x" })).rejects.toThrow(/anthropic 500/);
  });
});

describe("OpenAICompatProvider", () => {
  it("generate 走 chat/completions 并取 message.content", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      expect(String(url)).toBe("https://api.deepseek.com/chat/completions");
      const body = JSON.parse(String(init!.body));
      expect(body.messages[0]).toEqual({ role: "system", content: "S" });
      return jsonRes({ choices: [{ message: { content: "回复" } }] });
    };
    const p = new OpenAICompatProvider("k", "deepseek-chat", "https://api.deepseek.com", fetchFn);
    expect(await p.generate({ system: "S", prompt: "hi" })).toBe("回复");
  });
});

describe("TavilyProvider", () => {
  it("search 映射 results", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      expect(String(url)).toContain("tavily.com/search");
      expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer tk");
      return jsonRes({ results: [{ title: "T", url: "https://t", content: "C" }] });
    };
    const p = new TavilyProvider("tk", fetchFn);
    expect(await p.search("q")).toEqual([{ title: "T", url: "https://t", snippet: "C" }]);
  });
});

describe("router", () => {
  it("按配置构建", () => {
    expect(buildLlm({ provider: "mock", apiKey: "", model: "m" }).name).toBe("mock");
    expect(buildLlm({ provider: "anthropic", apiKey: "k", model: "m" }).name).toBe("anthropic");
    expect(buildLlm({ provider: "openai-compat", apiKey: "k", model: "m" }).name).toBe("openai-compat");
    expect(() => buildLlm({ provider: "nope", apiKey: "", model: "m" })).toThrow(/未知/);
    expect(buildSearch({ provider: "none", apiKey: "" })).toBeUndefined();
    expect(buildSearch({ provider: "tavily", apiKey: "k" })!.name).toBe("tavily");
  });
  it("openai-compat 主研究无 generateWithSearch（走检索注入路径）", () => {
    const p = buildLlm({ provider: "openai-compat", apiKey: "k", model: "m" });
    expect(p.generateWithSearch).toBeUndefined();
  });
  it("buildSearch router：需要 braveSearchKey，anysearch 可选", () => {
    const router = buildSearch({
      provider: "router", apiKey: "", braveSearchKey: "bs", braveAnswerKey: "", anysearchKey: "",
    });
    expect(router!.name).toBe("router");
    expect(() => buildSearch({ provider: "router", apiKey: "" })).toThrow(/BRAVE_SEARCH_API_KEY/);
  });
  it("buildSearch router：v2b 直连权威源（edgar/cninfo）无需额外 key，name 仍为 router", () => {
    const router = buildSearch({ provider: "router", apiKey: "", braveSearchKey: "bs" });
    expect(router!.name).toBe("router");
  });
  it("buildSearch router：v2c extras（store/sink）可选注入，不传也照常工作", () => {
    const withExtras = buildSearch(
      { provider: "router", apiKey: "", braveSearchKey: "bs" },
      { store: { name: "research-store", search: async () => [] }, sink: () => {} },
    );
    expect(withExtras!.name).toBe("router");
    const withoutExtras = buildSearch({ provider: "router", apiKey: "", braveSearchKey: "bs" });
    expect(withoutExtras!.name).toBe("router");
  });
});
