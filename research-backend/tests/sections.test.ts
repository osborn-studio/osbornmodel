import { describe, expect, it } from "vitest";
import { buildPlan, SECTION_TEMPLATES } from "../src/pipeline/sections";

describe("SECTION_TEMPLATES", () => {
  it("正好 7 段且 idx 连续", () => {
    expect(SECTION_TEMPLATES).toHaveLength(7);
    expect(SECTION_TEMPLATES.map((t) => t.idx)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("覆盖需求 #1 的关键词", () => {
    const all = SECTION_TEMPLATES.map((t) => t.title + t.focus).join("");
    for (const kw of ["行业", "竞争", "业务模式", "客户", "合作伙伴", "供应商", "股东"]) {
      expect(all).toContain(kw);
    }
  });
});

describe("buildPlan", () => {
  it("非制造业不含产能要点", () => {
    const plan = buildPlan("某咨询公司", false);
    expect(plan).toHaveLength(7);
    expect(plan[0].brief).not.toContain("产能利用率");
  });
  it("制造业第 1 段追加产能/供需/价格要点", () => {
    const plan = buildPlan("某电池厂", true);
    expect(plan[0].brief).toContain("产能利用率");
    expect(plan[0].brief).toContain("价格走势");
  });
  it("queries 内嵌公司名", () => {
    const plan = buildPlan("宁德时代", true);
    for (const p of plan) {
      expect(p.queries.length).toBeGreaterThan(0);
      expect(p.queries.join("")).toContain("宁德时代");
    }
  });
});
