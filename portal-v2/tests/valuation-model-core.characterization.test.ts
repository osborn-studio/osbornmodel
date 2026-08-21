/**
 * valuation-model-core characterization — NOT Excel-verified (ADR-004).
 *
 * 0.9.0 激活下限：覆盖 assumption / statement 两种输入模式、WACC>g 与非有限输入的
 * 拒绝路径、输出有限性、WACC/g 单调性、构造性零配平偏差（三表/现金桥），以及来源
 * 工作簿资产负债表校验未通过的**非阻断**提示。期望值由当前引擎实测钉住。
 */
import { describe, it, expect } from "vitest";
import {
  computeValuationModelCore,
  VALUATION_MODEL_CORE_DEFAULTS,
} from "@/lib/engine/models/valuation-model-core";

const OUTPUT_KEYS = [
  "perShare", "equityValue", "enterpriseValue", "pvExplicitFcff", "pvTerminal",
  "terminalPctEv", "forecastYears", "wacc", "terminalGrowth",
  "balanceSheetDelta", "cashBridgeDelta",
];

describe("valuation-model-core — 两种输入模式", () => {
  it("assumption 模式（默认向量）产出全部 11 个输出且有限", () => {
    const r = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    expect(Object.keys(r.outputs).sort()).toEqual([...OUTPUT_KEYS].sort());
    for (const key of OUTPUT_KEYS) {
      expect(Number.isFinite(r.outputs[key]), key).toBe(true);
    }
    expect(r.outputs.forecastYears).toBe(5);
    expect(r.cashflow).toHaveLength(5);
    expect(r.cashflowSeries.map((s) => s.key)).toContain("revenue");
  });

  it("statement 模式：FCFF 序列直接折现，经营科目列不出现", () => {
    const r = computeValuationModelCore({
      ...VALUATION_MODEL_CORE_DEFAULTS,
      mode: "statement",
      statementFcff: "120; 180; 240; 300; 360",
    });
    expect(r.outputs.forecastYears).toBe(5);
    expect(Number.isFinite(r.outputs.enterpriseValue)).toBe(true);
    expect(r.cashflowSeries.map((s) => s.key)).toEqual(["fcff", "discountedFcff"]);
    for (const row of r.cashflow) {
      expect(row.revenue).toBeUndefined();
    }
  });
});

describe("valuation-model-core — 拒绝路径", () => {
  it("WACC ≤ g 被拒绝", () => {
    expect(() =>
      computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS, wacc: 0.02, terminalGrowth: 0.025 }),
    ).toThrow(/WACC 必须大于永续增长率/);
  });

  it("非有限数值输入被拒绝", () => {
    expect(() =>
      computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS, wacc: "abc" }),
    ).toThrow(/有限数值/);
    expect(() =>
      computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS, shares: Number.NaN }),
    ).toThrow(/有限数值/);
  });
});

describe("valuation-model-core — 单调性与配平不变量", () => {
  it("WACC 越高 EV 越低；g 越高 EV 越高", () => {
    const base = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    const hiWacc = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS, wacc: 0.12 });
    const hiG = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS, terminalGrowth: 0.03 });
    expect(hiWacc.outputs.enterpriseValue).toBeLessThan(base.outputs.enterpriseValue);
    expect(hiG.outputs.enterpriseValue).toBeGreaterThan(base.outputs.enterpriseValue);
  });

  it("三表配平与现金桥偏差恒为 0（构造性配平）", () => {
    for (const vec of [
      { ...VALUATION_MODEL_CORE_DEFAULTS },
      { ...VALUATION_MODEL_CORE_DEFAULTS, mode: "statement", statementFcff: "50, 60, 70, 80, 90, 100" },
      { ...VALUATION_MODEL_CORE_DEFAULTS, netDebt: -200, openingCash: 500 },
    ]) {
      const r = computeValuationModelCore(vec);
      // toBe(0) 会区分 +0/-0（现金桥轧差可能产生 -0），用 === 语义钉住零偏差。
      expect(r.outputs.balanceSheetDelta === 0).toBe(true);
      expect(r.outputs.cashBridgeDelta === 0).toBe(true);
    }
  });
});

describe("valuation-model-core — 非阻断来源警告", () => {
  it("来源工作簿资产负债表校验未通过仅作为 warning，不抛错", () => {
    const r = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    const source = (r.warnings ?? []).find((w) => w.includes("来源警告"));
    expect(source).toBeDefined();
    expect(source).toMatch(/非阻断/);
  });
});
