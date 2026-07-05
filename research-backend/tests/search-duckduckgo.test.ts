import { describe, expect, it } from "vitest";
import { DuckDuckGoProvider, decodeUddg, parseDdgHtml } from "../src/providers/search/duckduckgo";

const HTML = `
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Finvestor.nvidia.com%2Fx&rut=abc">NVIDIA IR</a>
<a class="result__snippet" href="x">Record revenue of $60B...</a>
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fen.wikipedia.org%2FNvidia">Nvidia - Wikipedia</a>
<a class="result__snippet" href="y">American technology company...</a>`;

describe("decodeUddg", () => {
  it("解出 uddg 真实 URL", () => {
    expect(decodeUddg("//duckduckgo.com/l/?uddg=https%3A%2F%2Finvestor.nvidia.com%2Fx&rut=abc")).toBe(
      "https://investor.nvidia.com/x",
    );
  });
  it("非包装链接原样返回", () => {
    expect(decodeUddg("https://plain.com/a")).toBe("https://plain.com/a");
  });
});

describe("parseDdgHtml", () => {
  it("配对 title/url/snippet", () => {
    const out = parseDdgHtml(HTML);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      title: "NVIDIA IR",
      url: "https://investor.nvidia.com/x",
      provider: "duckduckgo",
      sourceType: "web",
      domain: "investor.nvidia.com",
    });
    expect(out[0].snippet).toContain("Record revenue");
  });
  it("空/不匹配 → []", () => {
    expect(parseDdgHtml("<div>nope</div>")).toEqual([]);
  });
});

describe("DuckDuckGoProvider.search", () => {
  it("GET html endpoint 带 UA，解析结果", async () => {
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      expect(String(url)).toContain("html.duckduckgo.com/html/");
      expect(String(url)).toContain("q=NVIDIA");
      expect((init!.headers as Record<string, string>)["User-Agent"]).toContain("Mozilla");
      return new Response(HTML, { status: 200 });
    }) as typeof globalThis.fetch;
    const out = await new DuckDuckGoProvider(fetchFn).search("NVIDIA", { maxResults: 5 });
    expect(out).toHaveLength(2);
  });

  it("非 2xx 抛错", async () => {
    const p = new DuckDuckGoProvider((async () => new Response("x", { status: 500 })) as typeof globalThis.fetch);
    await expect(p.search("q")).rejects.toThrow(/duckduckgo 500/);
  });
});
