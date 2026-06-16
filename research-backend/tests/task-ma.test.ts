import { describe, expect, it } from "vitest";
import { maScanTask as task } from "../src/tasks/ma-scan";
import { MockLlm, MockSearch } from "../src/providers/mock";

const deps = { primary: new MockLlm(), verifier: new MockLlm(), search: new MockSearch() };

describe("ma-scan", () => {
  it("validateInput 校验 keyword", () => {
    expect(task.validateInput({ keyword: "锂电池" }).ok).toBe(true);
    expect(task.validateInput({ keyword: "  " }).ok).toBe(false);
    expect(task.validateInput({}).ok).toBe(false);
  });
  it("plan 产出两段：已发生 + 意向", async () => {
    const v = task.validateInput({ keyword: "锂电池" });
    if (!v.ok) throw new Error(v.error);
    const plan = await task.plan(v.value, deps);
    expect(plan.units).toHaveLength(2);
    expect(plan.units[0].brief).toContain("买方");
    expect(plan.units[0].brief).toContain("对价");
    expect(plan.units[1].brief).toContain("意向");
    expect(plan.units.every((u) => u.queries.join("").includes("锂电池"))).toBe(true);
    expect(plan.report.title).toContain("锂电池");
  });
});
