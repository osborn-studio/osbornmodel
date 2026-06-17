import { describe, expect, it } from "vitest";
import { getTask, listTasks } from "../src/tasks/registry";
import { MockLlm, MockSearch } from "../src/providers/mock";

describe("registry", () => {
  it("注册 6 个任务", () => {
    const ids = listTasks().map((t) => t.id).sort();
    expect(ids).toEqual(["diligence", "ic-memo", "industry-chain", "investor-tracking", "ma-scan", "pe-portfolio"]);
  });
  it("getTask 未知返回 undefined", () => {
    expect(getTask("nope")).toBeUndefined();
  });
});

describe("diligence task", () => {
  const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };
  it("validateInput 校验 company", () => {
    expect(diligenceOk()).toBe(true);
    expect(getTask("diligence")!.validateInput({}).ok).toBe(false);
  });
  it("plan 产出 7 段 + 实体标题（mock）", async () => {
    const t = getTask("diligence")!;
    const v = t.validateInput({ company: "测试公司" });
    if (!v.ok) throw new Error(v.error);
    const plan = await t.plan(v.value, deps);
    expect(plan.units).toHaveLength(7);
    expect(plan.report.title).toContain("Mock");
  });
});

function diligenceOk(): boolean {
  return getTask("diligence")!.validateInput({ company: "宁德时代" }).ok;
}
