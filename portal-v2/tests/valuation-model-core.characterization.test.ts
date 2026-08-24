/**
 * valuation-model-core characterization（0.10.0）— NOT Excel-verified (ADR-004).
 *
 * 覆盖 assumption / statement 两种输入模式（statement 六序列内洽）、WACC>g 与
 * 非有限输入的拒绝路径、期初资产负债表不配平 fail-closed、输出有限性、WACC/g
 * 单调性、三表 roll-forward 配平不变量（资产侧与负债权益侧独立累计，残差 0），
 * 以及来源工作簿资产负债表校验未通过的**非阻断**提示。期望值由当前引擎实测钉住。
 */
import { describe, it, expect } from "vitest";
import {
  computeValuationModelCore,
  VALUATION_MODEL_CORE_DEFAULTS,
} from "@/lib/engine/models/valuation-model-core";

const OUTPUT_KEYS = [
  "perShare", "equityValue", "enterpriseValue", "pvExplicitFcff", "pvTerminal",
  "terminalPctEv", "forecastYears", "wacc", "terminalGrowth",
  "balanceSheetDelta", "cashBridgeDelta", "endingCash", "openingBalanceDelta",
];

describe("valuation-model-core — 两种输入模式", () => {
  it("assumption 模式（默认向量）产出全部 13 个输出且有限", () => {
    const r = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    expect(Object.keys(r.outputs).sort()).toEqual([...OUTPUT_KEYS].sort());
    for (const key of OUTPUT_KEYS) {
      expect(Number.isFinite(r.outputs[key]), key).toBe(true);
    }
    expect(r.outputs.forecastYears).toBe(5);
    expect(r.cashflow).toHaveLength(5);
    expect(r.cashflowSeries.map((s) => s.key)).toContain("revenue");
  });

  it("statement 模式：六序列内洽向量同样产出经营科目列与三表日程", () => {
    const r = computeValuationModelCore({
      ...VALUATION_MODEL_CORE_DEFAULTS,
      mode: "statement",
    });
    expect(r.outputs.forecastYears).toBe(5);
    expect(Number.isFinite(r.outputs.enterpriseValue)).toBe(true);
    expect(r.cashflowSeries.map((s) => s.key)).toEqual([
      "revenue", "ebit", "nopat", "fcff", "discountedFcff", "endingCash",
    ]);
    for (const row of r.cashflow) {
      expect(row.revenue).toBeDefined();
    }
    expect(r.schedules.balance).toHaveLength(5);
    expect(r.schedules.cashFlow).toHaveLength(5);
  });

  it("0.9 默认 DCF 数值保持：assumption 默认向量的 EV/股权/每股与 0.9.0 逐位一致（经济等价）", () => {
    const r = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    // 0.9.0 发布时实测钉住的默认向量结果（frozen-0.9.0 黄金值）。
    expect(r.outputs.enterpriseValue).toBe(2589.190665);
    expect(r.outputs.equityValue).toBe(2489.190665);
    expect(r.outputs.perShare).toBe(24.891907);
    expect(r.outputs.pvExplicitFcff).toBe(737.371553);
    expect(r.outputs.pvTerminal).toBe(1851.819112);
  });
});

describe("valuation-model-core — 拒绝路径（fail-closed）", () => {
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

  it("期初资产负债表不配平被拒绝（fail-closed，不得静默轧差）", () => {
    expect(() =>
      computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS, openingEquity: 999 }),
    ).toThrow(/期初资产负债表不配平/);
  });

  it("statement 六序列勾稽不一致被拒绝", () => {
    expect(() =>
      computeValuationModelCore({
        ...VALUATION_MODEL_CORE_DEFAULTS,
        mode: "statement",
        statementFcff: "164; 179; 194; 209; 999",
      }),
    ).toThrow(/勾稽不一致/);
  });

  it("statement 序列期数不一致被拒绝", () => {
    expect(() =>
      computeValuationModelCore({
        ...VALUATION_MODEL_CORE_DEFAULTS,
        mode: "statement",
        statementRevenue: "1100; 1200; 1300",
      }),
    ).toThrow(/期数必须一致/);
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

  it("三表配平与现金桥偏差恒为 0（两种模式 + 净现金情形 + 循环贷记情形）", () => {
    for (const vec of [
      { ...VALUATION_MODEL_CORE_DEFAULTS },
      { ...VALUATION_MODEL_CORE_DEFAULTS, mode: "statement" },
      { ...VALUATION_MODEL_CORE_DEFAULTS, netDebt: -200, openingCash: 500, openingEquity: 740 },
      {
        ...VALUATION_MODEL_CORE_DEFAULTS, mode: "statement",
        statementFcff: "-410; -410; -410; -410; -410",
        statementRevenue: "500; 450; 400; 350; 300",
        statementEbit: "-500; -500; -500; -500; -500",
        statementDa: "20; 20; 20; 20; 20",
        statementCapex: "30; 30; 30; 30; 30",
        statementDeltaWc: "0; 0; 0; 0; 0",
      },
    ]) {
      const r = computeValuationModelCore(vec);
      // toBe(0) 会区分 +0/-0（轧差可能产生 -0），用 === 语义钉住零偏差。
      expect(r.outputs.balanceSheetDelta === 0).toBe(true);
      expect(r.outputs.cashBridgeDelta === 0).toBe(true);
    }
  });

  it("循环贷记情形：现金被 floor 到 0，缺口显式进入债务与告警", () => {
    const r = computeValuationModelCore({
      ...VALUATION_MODEL_CORE_DEFAULTS, mode: "statement",
      statementFcff: "-410; -410; -410; -410; -410",
      statementRevenue: "500; 450; 400; 350; 300",
      statementEbit: "-500; -500; -500; -500; -500",
      statementDa: "20; 20; 20; 20; 20",
      statementCapex: "30; 30; 30; 30; 30",
      statementDeltaWc: "0; 0; 0; 0; 0",
    });
    expect(r.outputs.endingCash).toBe(0);
    expect(r.schedules.cashFlow[0].revolverDraw).toBe(310); // 100 现金 + (-410) → 缺 310
    expect(r.schedules.cashFlow.at(-1)!.revolverDraw).toBe(410);
    const finalDebt = r.schedules.balance.at(-1)!.debt;
    expect(finalDebt).toBe(200 + 310 + 410 * 4); // 期初债务 + 累计循环贷记
    expect((r.warnings ?? []).some((w) => w.includes("循环贷款"))).toBe(true);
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
