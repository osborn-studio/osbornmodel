import { describe, expect, it } from "vitest";
import { investorTrackingTask as task } from "../src/tasks/investor-tracking";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };

describe("investor-tracking", () => {
  it("validateInput 解析多行名录", () => {
    const v = task.validateInput({ names: "红杉中国\n高瓴资本\n\nIDG资本", period: "近一个月" });
    expect(v.ok).toBe(true);
    if (v.ok) { expect(v.value.names).toEqual(["红杉中国", "高瓴资本", "IDG资本"]); expect(v.value.period).toBe("近一个月"); }
  });
  it("validateInput 支持数组名录", () => {
    const v = task.validateInput({ names: ["A", "B"] });
    expect(v.ok).toBe(true);
  });
  it("空名录报错", () => {
    expect(task.validateInput({ names: "  \n " }).ok).toBe(false);
    expect(task.validateInput({}).ok).toBe(false);
  });
  it("超过 20 个对象报错", () => {
    const many = Array.from({ length: 21 }, (_, i) => `对象${i}`);
    expect(task.validateInput({ names: many }).ok).toBe(false);
  });
  it("plan 每个对象一个 unit，标题=对象名", async () => {
    const v = task.validateInput({ names: ["红杉中国", "高瓴资本"], period: "近一个月" });
    if (!v.ok) throw new Error(v.error);
    const plan = await task.plan(v.value, deps);
    expect(plan.units).toHaveLength(2);
    expect(plan.units.map((u) => u.title)).toEqual(["红杉中国", "高瓴资本"]);
    expect(plan.units[0].brief).toContain("近一个月");
    expect(plan.units[0].brief).toContain("新增投资");
    expect(plan.units[0].queries.join("")).toContain("红杉中国");
    expect(plan.report.title).toContain("投资人");
    expect(plan.report.subtitle).toContain("2");
  });
});
