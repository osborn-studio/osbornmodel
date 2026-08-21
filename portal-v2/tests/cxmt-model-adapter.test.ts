/**
 * WP-27：cxmt-double-band 工作台适配器测试。
 *
 * 锚点 = WP-24 characterization 黄金值（引擎逐字节保持 e48f253）：
 *   cycle 18.8925200630516 / paradigm 24.2112032700109。
 * 适配器不得重复公式：只验证投影、隔离与 fail-closed 行为。
 */
import { describe, expect, it } from "vitest";
import { cxmtDoubleBand, cxmtProjectInputs, computeCxmtWorkbench } from "@/lib/engine/models/cxmt-double-band/model";
import { CXMT_DEFAULT_INPUTS } from "@/lib/engine/models/cxmt-double-band/defaults";
import { computeCxmtDoubleBand } from "@/lib/engine/models/cxmt-double-band/compute";
import { initialValues } from "@/lib/models/workbench/logic";
import { getModel, listModels } from "@/lib/engine/registry";

const CYCLE_ANCHOR = 18.8925200630516;
const PARADIGM_ANCHOR = 24.2112032700109;

function defaults(): Record<string, number | string> {
  return initialValues(cxmtDoubleBand.inputs);
}

const defaultResult = () => computeCxmtWorkbench(defaults());

describe("cxmt-double-band 适配器 — 黄金锚点", () => {
  it("元数据默认值复现 cycle 18.8925200630516 / paradigm 24.2112032700109", () => {
    const r = defaultResult();
    expect(r.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(r.outputs.paradigmPerShare).toBeCloseTo(PARADIGM_ANCHOR, 12);
    expect(r.outputs.bandLower).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(r.outputs.bandUpper).toBeCloseTo(PARADIGM_ANCHOR, 12);
    expect(r.confirmedBand.rule).toBe("ordered-envelope-v1");
  });

  it("与引擎主入口对 canonical 默认输入的结果逐位一致", () => {
    const direct = computeCxmtDoubleBand(CXMT_DEFAULT_INPUTS);
    const adapted = defaultResult();
    expect(adapted.outputHash).toBe(direct.outputHash);
    expect(adapted.outputs.cyclePerShare).toBe(direct.outputs.cyclePerShare);
    expect(adapted.outputs.paradigmPerShare).toBe(direct.outputs.paradigmPerShare);
  });
});

describe("cxmt-double-band 适配器 — 路径本地与投影", () => {
  it("cycle 折现输入只影响周期路径；paradigm 折现输入只影响范式路径", () => {
    const base = defaultResult();
    const cycleMoved = computeCxmtWorkbench({ ...defaults(), cycle_wacc: 0.19 });
    expect(cycleMoved.outputs.cyclePerShare).not.toBeCloseTo(base.outputs.cyclePerShare, 6);
    expect(cycleMoved.outputs.paradigmPerShare).toBeCloseTo(PARADIGM_ANCHOR, 12);
    const paradigmMoved = computeCxmtWorkbench({ ...defaults(), paradigm_wacc: 0.15 });
    expect(paradigmMoved.outputs.paradigmPerShare).not.toBeCloseTo(base.outputs.paradigmPerShare, 6);
    expect(paradigmMoved.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
  });

  it("范式收入缩放是显式命名的范式行系缩放，不作用于周期路径", () => {
    const scaled = computeCxmtWorkbench({ ...defaults(), paradigm_revenueScale: 1.1 });
    expect(scaled.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(scaled.outputs.paradigmPerShare).not.toBeCloseTo(PARADIGM_ANCHOR, 6);
    expect(scaled.paradigm.inputs.revenue[0]).toBeCloseTo(CXMT_DEFAULT_INPUTS.paradigm.revenue[0] * 1.1, 12);
  });

  it("周期 FCFF 缩放同时作用于显式序列与归一化终值 FCFF", () => {
    const scaled = computeCxmtWorkbench({ ...defaults(), cycle_fcffScale: 0.5 });
    expect(scaled.cycle.inputs.fcff[0]).toBeCloseTo(CXMT_DEFAULT_INPUTS.cycle.fcff[0] * 0.5, 12);
    expect(scaled.cycle.inputs.terminalNormalizedFcff).toBeCloseTo(CXMT_DEFAULT_INPUTS.cycle.terminalNormalizedFcff * 0.5, 12);
  });

  it("投影结果是 fresh deep copy：修改投影不污染冻结默认模板", () => {
    const a = cxmtProjectInputs(defaults());
    a.cycle.fcff[0] = 999;
    a.paradigm.revenue[0] = 999;
    expect(CXMT_DEFAULT_INPUTS.cycle.fcff[0]).toBe(-348.222);
    expect(CXMT_DEFAULT_INPUTS.paradigm.revenue[0]).toBe(2798.25768);
    expect(defaultResult().outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
  });

  it("结果对象被调用方改动后，后续运行仍复现锚点（无状态泄漏）", () => {
    const r = defaultResult();
    r.cycle.fcff[0] = 0;
    r.outputs.cyclePerShare = 0;
    expect(defaultResult().outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
  });
});

describe("cxmt-double-band 适配器 — 拒绝未知/跨模型数据", () => {
  it("未知 key 与跨模型（cross-skill）数据不进入引擎输入，也不改变结果", () => {
    const clean = defaultResult();
    const polluted = computeCxmtWorkbench({
      ...defaults(),
      wacc: 0.09,
      revenue: [1, 2, 3],
      "equity.blth-dcf": { per_share: 999 },
      extra: { deep: { value: 1 } },
    } as unknown as Record<string, number | string>);
    expect(polluted.outputHash).toBe(clean.outputHash);
    expect(polluted.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(polluted.outputs.paradigmPerShare).toBeCloseTo(PARADIGM_ANCHOR, 12);
    // 生效输入回显只含引擎契约白名单 key。
    expect(Object.keys(polluted.cycle.inputs).sort()).toEqual(["fcff", "fcffScale", "g", "terminalNormalizedFcff", "wacc"]);
    expect(Object.keys(polluted.paradigm.inputs).sort()).toEqual([
      "capex", "da", "g", "grossMargin", "minorityInterestRatio", "opexRatio", "revenue", "tax", "terminalGrossMargin", "wacc", "wcRatio",
    ]);
  });

  it("非有限数值回落 canonical 默认值（fail-closed 不崩溃）", () => {
    const r = computeCxmtWorkbench({ ...defaults(), shared_shares: Number.NaN, cycle_wacc: Infinity, paradigm_g: "not-a-number" as unknown as number });
    expect(r.outputs.cyclePerShare).toBeCloseTo(CYCLE_ANCHOR, 12);
    expect(r.outputs.paradigmPerShare).toBeCloseTo(PARADIGM_ANCHOR, 12);
  });
});

describe("cxmt-double-band 适配器 — 字段与注册表规范", () => {
  it("所有输入字段带 group/min/max/有限 default，输出带 format", () => {
    for (const f of cxmtDoubleBand.inputs) {
      expect(f.group.length).toBeGreaterThan(0);
      expect(typeof f.default).toBe("number");
      expect(Number.isFinite(f.default as number)).toBe(true);
      expect(f.min).toBeDefined();
      expect(f.max).toBeDefined();
      expect((f.min as number) <= (f.default as number)).toBe(true);
      expect((f.default as number) <= (f.max as number)).toBe(true);
    }
    for (const o of cxmtDoubleBand.outputs) {
      expect(["pct", "x", "currency", "number"]).toContain(o.format);
    }
  });

  it("registry 注册 cxmt-double-band 且未伪造发布版本（预发布，version 缺席）", () => {
    expect(listModels().map((m) => m.id)).toContain("cxmt-double-band");
    const model = getModel("cxmt-double-band");
    expect(model).toBeDefined();
    expect(model!.compute).toBe(computeCxmtWorkbench);
    // releases.json 未登记发布行 → withVersion 原样返回，版本元数据显式缺席。
    expect(model!.version).toBeUndefined();
  });

  it("其余已注册引擎不受影响（blth/core 快速回归）", () => {
    expect(getModel("blth-dcf")).toBeDefined();
    expect(getModel("valuation-model-core")).toBeDefined();
    expect(defaultResult().engineVersion).toBe("1.0.0");
  });
});
