import { describe, expect, it } from "vitest";
import { pePortfolioTask as task } from "../src/tasks/pe-portfolio";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };

describe("pe-portfolio", () => {
  it("validateInput 校验 fund", () => {
    expect(task.validateInput({ fund: "高瓴资本" }).ok).toBe(true);
    expect(task.validateInput({ fund: "" }).ok).toBe(false);
  });
  it("plan 产出三段概览/明细/动态", async () => {
    const v = task.validateInput({ fund: "高瓴资本" });
    if (!v.ok) throw new Error(v.error);
    const plan = await task.plan(v.value, deps);
    expect(plan.units).toHaveLength(3);
    const titles = plan.units.map((u) => u.title).join();
    expect(titles).toContain("概览");
    expect(titles).toContain("明细");
    expect(plan.units.some((u) => u.brief.includes("财务表现"))).toBe(true);
    expect(plan.units.every((u) => u.queries.join("").includes("高瓴资本"))).toBe(true);
    expect(plan.report.title).toContain("高瓴资本");
  });
});
