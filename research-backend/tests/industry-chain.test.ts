import { describe, expect, it } from "vitest";
import { industryChainTask, DIMENSIONS_15 } from "../src/tasks/industry-chain";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = () => ({ primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() });

describe("industryChainTask.validateInput", () => {
  it("行业必填", () => {
    expect(industryChainTask.validateInput({}).ok).toBe(false);
    expect(industryChainTask.validateInput({ industry: "  " }).ok).toBe(false);
  });
  it("默认区域注入", () => {
    const r = industryChainTask.validateInput({ industry: "数据中心" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(String(r.value.regions)).toContain("北美");
  });
  it("自定义区域透传", () => {
    const r = industryChainTask.validateInput({ industry: "光伏", regions: "中国、欧洲" });
    if (r.ok) expect(r.value.regions).toBe("中国、欧洲");
  });
});

describe("DIMENSIONS_15", () => {
  it("正好 15 维且覆盖关键词", () => {
    expect(DIMENSIONS_15).toHaveLength(15);
    const all = DIMENSIONS_15.join("");
    for (const kw of ["市场规模", "复合增速", "生命周期", "政策", "技术", "壁垒", "毛利", "供需", "竞争格局", "数据中心", "商业落地", "投资机会", "风险", "跟踪"]) {
      expect(all).toContain(kw);
    }
  });
});

describe("industryChainTask.plan", () => {
  it("数据中心走内置结构：概述 + 10 细分领域，标题带【上/中/下游】", async () => {
    const r = industryChainTask.plan({ industry: "数据中心", regions: "中国、北美" }, deps());
    const plan = await r;
    expect(plan.units).toHaveLength(11); // 1 概述 + 10 分支
    expect(plan.units[0].title).toContain("全景");
    const titles = plan.units.map((u) => u.title).join("");
    expect(titles).toContain("【上游】");
    expect(titles).toContain("【中游】");
    expect(titles).toContain("【下游】");
    // 分支 brief 含 15 维与区域
    const b1 = plan.units[1];
    expect(b1.brief).toContain("15");
    expect(b1.brief).toContain("中国、北美");
    expect(plan.report.title).toContain("数据中心");
    expect(plan.report.subtitle).toContain("15 维");
  });

  it("非 DC 行业用 LLM 拆解（mock 返回 branches JSON）", async () => {
    const primary = new MockLlm([
      { match: "拆解", reply: JSON.stringify({ branches: [
        { tier: "上游", name: "多晶硅", detail: "硅料" },
        { tier: "中游", name: "电池片", detail: "PERC/TOPCon" },
        { tier: "下游", name: "电站", detail: "集中式/分布式" },
      ] }) },
    ]);
    const plan = await industryChainTask.plan({ industry: "光伏", regions: "中国" }, { primary, verifier: new MockLlm(), search: new MockSearch() });
    expect(plan.units).toHaveLength(4); // 概述 + 3
    expect(plan.units.map((u) => u.title).join("")).toContain("多晶硅");
  });

  it("LLM 拆解失败时兜底用 DC 结构", async () => {
    const primary = new MockLlm([{ match: "拆解", reply: "不是JSON" }]);
    const plan = await industryChainTask.plan({ industry: "某冷门行业", regions: "中国" }, { primary, verifier: new MockLlm(), search: new MockSearch() });
    expect(plan.units.length).toBeGreaterThan(1);
  });
});
