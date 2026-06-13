import { describe, expect, it } from "vitest";
import type { Entity } from "../src/pipeline/entity";
import { draftSection } from "../src/pipeline/research";
import { buildPlan } from "../src/pipeline/sections";
import { MockLlm, MockSearch } from "../src/providers/mock";

const entity: Entity = {
  canonicalName: "宁德时代新能源科技股份有限公司",
  listed: true, summary: "动力电池龙头", isManufacturing: true, ambiguous: false,
};

describe("draftSection", () => {
  it("原生搜索路径：返回正文与 citations", async () => {
    const llm = new MockLlm([{ match: "撰写本章节", reply: "## 行业\n- 要点" }]);
    const plan = buildPlan(entity.canonicalName, true)[0];
    const d = await draftSection(plan, entity, llm, undefined);
    expect(d.draftMd).toContain("行业");
    expect(d.citations.length).toBeGreaterThan(0);
    expect(d.degraded).toBe(false);
  });
  it("检索注入路径：prompt 含检索结果，citations 来自检索且去重", async () => {
    const llm = new MockLlm([{ match: "撰写本章节", reply: "正文 [1]" }]);
    (llm as unknown as { generateWithSearch?: unknown }).generateWithSearch = undefined;
    const search = new MockSearch([
      { title: "新闻A", url: "https://a", snippet: "片段A" },
      { title: "新闻A重复", url: "https://a", snippet: "片段A2" },
      { title: "新闻B", url: "https://b", snippet: "片段B" },
    ]);
    const plan = buildPlan(entity.canonicalName, true)[1];
    const d = await draftSection(plan, entity, llm, search);
    expect(llm.calls[0].prompt).toContain("片段A");
    expect(d.citations.map((c) => c.url)).toEqual(["https://a", "https://b"]);
  });
  it("无 SearchProvider 也能起草（上下文为空）", async () => {
    const llm = new MockLlm([{ match: "撰写本章节", reply: "正文" }]);
    (llm as unknown as { generateWithSearch?: unknown }).generateWithSearch = undefined;
    const plan = buildPlan(entity.canonicalName, false)[2];
    const d = await draftSection(plan, entity, llm, undefined);
    expect(d.draftMd).toBe("正文");
    expect(d.citations).toEqual([]);
  });
});
