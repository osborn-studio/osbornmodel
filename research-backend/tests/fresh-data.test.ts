import { describe, expect, it } from "vitest";
import { buildFreshData, buildUnavailableFreshData, freshFactsToContext } from "../src/fresh-data";
import type { SearchProvider } from "../src/providers/types";
import { extractAssumptions } from "../src/dcf/extract";
import { MockLlm } from "../src/providers/mock";

const fakeSearch = (results: any[]): SearchProvider => ({ name: "fake", async search() { return results; } });

describe("buildFreshData", () => {
  it("把权威搜索结果整理为带引用的 facts", async () => {
    const search = fakeSearch([{ title: "宁德时代2025三季报", url: "https://static.cninfo.com.cn/x.PDF", snippet: "营收 2600 亿", sourceType: "authoritative", domain: "cninfo.com.cn", date: "2025-10-30" }]);
    const fd = await buildFreshData(search, { entity: "宁德时代", fields: ["财报"] });
    expect(fd.entity).toBe("宁德时代");
    expect(fd).toMatchObject({
      status: "fresh",
      degradationReason: null,
      provider: "fake",
      query: "宁德时代 财报",
    });
    expect(fd.facts.length).toBeGreaterThan(0);
    expect(fd.facts[0].source).toMatchObject({ url: "https://static.cninfo.com.cn/x.PDF", domain: "cninfo.com.cn" });
  });
  it("搜索成功但为空 → 明确 empty，不伪装成 fresh", async () => {
    const fd = await buildFreshData(fakeSearch([]), { entity: "x", fields: [] });
    expect(fd).toMatchObject({ status: "empty", degradationReason: null, facts: [] });
  });
  it("搜索抛错 → 明确 degraded，且不泄露原始错误", async () => {
    const bad: SearchProvider = { name: "bad", async search() { throw new Error("search-token=never-leak"); } };
    const fd = await buildFreshData(bad, { entity: "x", fields: [] });
    expect(fd).toMatchObject({ status: "degraded", degradationReason: "SEARCH_FAILED", facts: [] });
    expect(JSON.stringify(fd)).not.toContain("never-leak");
  });
  it("search 未配置 → 生成可持久化的明确降级证据", () => {
    const fd = buildUnavailableFreshData({ entity: "x", fields: ["最新财报"] }, () => "2026-08-02T12:00:00.000Z");
    expect(fd).toMatchObject({
      entity: "x",
      status: "degraded",
      degradationReason: "SEARCH_NOT_CONFIGURED",
      provider: "unconfigured",
      attemptedAt: "2026-08-02T12:00:00.000Z",
    });
  });
  it("拒绝把非 HTTP(S) 搜索链接写进来源证据", async () => {
    const fd = await buildFreshData(fakeSearch([
      { title: "bad", url: "javascript:alert(1)", snippet: "x" },
      { title: "good", url: "https://example.com/a", snippet: "ok" },
    ]), { entity: "x", fields: [] });
    expect(fd.facts).toHaveLength(1);
    expect(fd.facts[0].source.url).toBe("https://example.com/a");
  });
});

describe("freshFactsToContext", () => {
  it("把 facts 渲染为带引用的最新数据文本块", () => {
    const text = freshFactsToContext(
      "2025-10-30",
      [{ field: "最新财报", value: "营收 2600 亿", source: { title: "宁德时代2025三季报", url: "https://static.cninfo.com.cn/x.PDF" } }],
    );
    expect(text).toContain("最新数据（截至 2025-10-30）");
    expect(text).toContain("营收 2600 亿");
    expect(text).toContain("[来源: 宁德时代2025三季报 https://static.cninfo.com.cn/x.PDF]");
  });

  it("facts 为空 → 返回空字符串（不注入无意义的空 block）", () => {
    expect(freshFactsToContext("2025-10-30", [])).toBe("");
  });
});

describe("DCF 流程注入 fresh-data（非致命）", () => {
  it("注入用的 search 抛错时，extractAssumptions 仍正常返回（不因 fresh-data 失败而崩）", async () => {
    const llm = new MockLlm([{ match: "DCF", reply: JSON.stringify({ wacc: 0.09, terminalG: 0.03 }) }]);
    const bad: SearchProvider = { name: "bad", async search() { throw new Error("search down"); } };
    const a = await extractAssumptions(llm, bad, "某公司");
    expect(a.wacc).toBeCloseTo(0.09, 6);
    expect(a.revenueLines.length).toBeGreaterThanOrEqual(1);
  });

  it("search 未配置（undefined）时，DCF 路径不受影响", async () => {
    const llm = new MockLlm([{ match: "DCF", reply: JSON.stringify({ wacc: 0.08 }) }]);
    const a = await extractAssumptions(llm, undefined, "某公司");
    expect(a.wacc).toBeCloseTo(0.08, 6);
  });
});
