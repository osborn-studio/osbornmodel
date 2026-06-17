import { describe, it, expect } from "vitest";
import { computeDcIdc } from "@/lib/engine/models/dc-idc/compute";
import { DC_DEFAULTS } from "@/lib/engine/models/dc-idc/defaults";

const r = computeDcIdc({ ...DC_DEFAULTS });
const o = r.outputs;

const ltv = DC_DEFAULTS.ltv as number;
const constructionYears = DC_DEFAULTS.construction_years as number;
const holdYears = DC_DEFAULTS.hold_years as number;

/**
 * ⚠️ 源真值 Excel 未提供。本套测试以合理不变式（invariants）+ 引擎校准基线
 * 作为回归护栏，遵循其他模型（msm / logistics）的两层风格。
 */
// eslint-disable-next-line no-console
console.log(
  "DC-IDC 实测（默认）:\n" +
    (
      [
        ["capex_total", o.capex_total, "万元"],
        ["equity", o.equity, "万元"],
        ["loan", o.loan, "万元"],
        ["stable_noi", o.stable_noi, "万元"],
        ["yoc_stable", o.yoc_stable * 100, "%"],
        ["ebitda_margin", o.ebitda_margin * 100, "%"],
        ["unlevered_irr", o.unlevered_irr * 100, "%"],
        ["levered_irr", o.levered_irr * 100, "%"],
        ["moic", o.moic, "x"],
        ["payback_years", o.payback_years, "年"],
        ["exit_value", o.exit_value, "万元"],
      ] as const
    )
      .map(([k, v, u]) => `  ${String(k).padEnd(16)} ${Number(v).toFixed(3)}${u}`)
      .join("\n"),
);

describe("A. DC-IDC 确定性不变式", () => {
  it("总投资为正", () => {
    expect(o.capex_total).toBeGreaterThan(0);
  });
  it("股本 = 总投资 × (1 - LTV)", () => {
    expect(o.equity).toBeCloseTo(o.capex_total * (1 - ltv), 6);
  });
  it("贷款 + 股本 ≈ 总投资", () => {
    expect(o.loan + o.equity).toBeCloseTo(o.capex_total, 6);
  });
  it("稳定上架率 = 0.9", () => {
    expect(o.stable_occupancy).toBe(0.9);
  });
  it("稳定期 YoC 在 (0,1) 区间", () => {
    expect(o.yoc_stable).toBeGreaterThan(0);
    expect(o.yoc_stable).toBeLessThan(1);
  });
  it("EBITDA 利润率在 (0,1) 区间", () => {
    expect(o.ebitda_margin).toBeGreaterThan(0);
    expect(o.ebitda_margin).toBeLessThan(1);
  });
  it("退出估值为正", () => {
    expect(o.exit_value).toBeGreaterThan(0);
  });
});

describe("B. DC-IDC 回报方向", () => {
  it("无杠杆与杠杆 IRR 均为有限数", () => {
    expect(Number.isFinite(o.unlevered_irr)).toBe(true);
    expect(Number.isFinite(o.levered_irr)).toBe(true);
  });
  it("杠杆 IRR > 无杠杆 IRR（YoC>贷款利率时正杠杆）", () => {
    expect(o.yoc_stable).toBeGreaterThan(DC_DEFAULTS.loan_rate as number);
    expect(o.levered_irr).toBeGreaterThan(o.unlevered_irr);
  });
  it("MOIC（杠杆）> 1", () => {
    expect(o.moic).toBeGreaterThan(1);
  });
});

describe("C. 结构完整性", () => {
  it("现金流长度 = 建设期 + 持有期", () => {
    expect(r.cashflow.length).toBe(constructionYears + holdYears);
  });
  it("敏感性两格且数值均为有限数", () => {
    expect(r.sensitivity.length).toBe(2);
    for (const g of r.sensitivity)
      for (const row of g.values) for (const v of row) expect(Number.isFinite(v)).toBe(true);
  });
});
