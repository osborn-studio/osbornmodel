import { describe, expect, it } from "vitest";
import { resolveEntity } from "../src/pipeline/entity";
import { MockLlm, MockSearch } from "../src/providers/mock";

const ENTITY_JSON = JSON.stringify({
  canonicalName: "宁德时代新能源科技股份有限公司",
  listed: true, ticker: "300750.SZ", website: "https://www.catl.com",
  summary: "全球动力电池龙头", isManufacturing: true, ambiguous: false,
});

describe("resolveEntity", () => {
  it("有 generateWithSearch 时直接用原生搜索", async () => {
    const llm = new MockLlm([{ match: "确认公司主体", reply: ENTITY_JSON }]);
    const e = await resolveEntity("宁德时代", undefined, llm, undefined);
    expect(e.canonicalName).toContain("宁德时代");
    expect(e.isManufacturing).toBe(true);
  });
  it("无原生搜索时走 SearchProvider 注入上下文", async () => {
    const llm = new MockLlm([{ match: "确认公司主体", reply: ENTITY_JSON }]);
    // 删除原生搜索能力以走检索分支
    (llm as unknown as { generateWithSearch?: unknown }).generateWithSearch = undefined;
    const search = new MockSearch([{ title: "CATL", url: "https://x", snippet: "电池" }]);
    const e = await resolveEntity("宁德时代", "关注产能", llm, search);
    expect(e.listed).toBe(true);
    const prompt = llm.calls[0].prompt;
    expect(prompt).toContain("CATL");
    expect(prompt).toContain("关注产能");
  });
  it("模型输出无法解析时抛错", async () => {
    const llm = new MockLlm([], "完全不是 JSON");
    await expect(resolveEntity("X", undefined, llm, undefined)).rejects.toThrow(/实体确认失败/);
  });
});
