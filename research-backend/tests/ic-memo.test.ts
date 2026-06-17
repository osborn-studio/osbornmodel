import { describe, expect, it } from "vitest";
import { icMemoTask as task } from "../src/tasks/ic-memo";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };

describe("ic-memo", () => {
  it("validateInput 校验 target（必填）与 dealContext（选填）", () => {
    expect(task.validateInput({ target: "某数据中心项目" }).ok).toBe(true);
    expect(task.validateInput({ target: "某数据中心项目", dealContext: "对价10亿，估值15x" }).ok).toBe(true);
    expect(task.validateInput({ target: "  " }).ok).toBe(false);
    expect(task.validateInput({}).ok).toBe(false);
    expect(task.validateInput({ target: "x".repeat(101) }).ok).toBe(false);
    expect(task.validateInput({ target: "标的", dealContext: "x".repeat(2001) }).ok).toBe(false);
  });
  it("validateInput 仅在提供时保留 dealContext", () => {
    const a = task.validateInput({ target: "标的" });
    if (!a.ok) throw new Error(a.error);
    expect(a.value.dealContext).toBeUndefined();
    const b = task.validateInput({ target: "标的", dealContext: "交易条款" });
    if (!b.ok) throw new Error(b.error);
    expect(b.value.dealContext).toBe("交易条款");
  });
  it("plan 产出 8 段（idx 1-8）标准上会框架", async () => {
    const v = task.validateInput({ target: "某数据中心项目", dealContext: "对价10亿，估值15x，收购60%" });
    if (!v.ok) throw new Error(v.error);
    const plan = await task.plan(v.value, deps);
    expect(plan.units).toHaveLength(8);
    expect(plan.units.map((u) => u.idx)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(plan.units[0].title).toContain("交易标的");
    expect(plan.units[1].title).toContain("交易结构");
    expect(plan.units[2].title).toContain("行业");
    expect(plan.units[3].title).toContain("标的公司");
    expect(plan.units[4].title).toContain("财务");
    expect(plan.units[5].title).toContain("投资亮点");
    expect(plan.units[6].title).toContain("风险");
    expect(plan.units[7].title).toContain("退出");
    expect(plan.units.every((u) => u.queries.join("").includes("某数据中心项目"))).toBe(true);
    expect(plan.units[1].brief).toContain("对价10亿");
    expect(plan.report.title).toContain("某数据中心项目");
    expect(plan.report.title).toContain("投资上会报告");
    expect(plan.report.subtitle).toContain("8 段");
  });
  it("plan 无 dealContext 时不注入交易背景", async () => {
    const v = task.validateInput({ target: "测试标的" });
    if (!v.ok) throw new Error(v.error);
    const plan = await task.plan(v.value, deps);
    expect(plan.units).toHaveLength(8);
    expect(plan.units[0].brief).not.toContain("已知交易背景");
  });
});
