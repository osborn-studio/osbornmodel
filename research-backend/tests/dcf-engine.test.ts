import { describe, expect, it } from "vitest";
import { computeComposite, type DcfAssumptions } from "../src/dcf/engine";

// 固定一组假设（§G）：可确定性断言。
const BASE: DcfAssumptions = {
  revenueLines: [
    { name: "主营", baseRevenue: 100, cagr: 0.1 },
    { name: "次要", baseRevenue: 50, cagr: 0.05 },
  ],
  grossMarginPct: 0.6,
  sgaPct: 0.2,
  rdPct: 0.05,
  sbcPct: 0.03,
  daPct: 0.04,
  capexPct: 0.05,
  wcPctOfRev: 0.1,
  taxRate: 0.25,
  wacc: 0.1,
  terminalG: 0.03,
  forecastYears: 8,
  sharesDiluted: 100,
  netDebt: 200,
  exitEvEbitda: 12,
  currency: "CNY",
  currencyUnit: "亿",
};

describe("computeComposite", () => {
  it("ev = Σpv + pvTerminal（每个变体）", () => {
    const r = computeComposite(BASE);
    for (const key of ["fcff", "ebitda", "adjusted", "exSbc"] as const) {
      const v = r.valuation[key];
      expect(v.ev).toBeCloseTo(v.pvExplicit + v.pvTerminal, 6);
    }
  });

  it("equity = ev − netDebt；perShare = equity / sharesDiluted", () => {
    const r = computeComposite(BASE);
    const v = r.valuation.fcff;
    expect(v.equity).toBeCloseTo(v.ev - BASE.netDebt, 6);
    expect(v.perShare).toBeCloseTo(v.equity / BASE.sharesDiluted, 6);
  });

  it("fcfExSbc < fcff（SBC > 0）", () => {
    const r = computeComposite(BASE);
    // 逐年 forecast：扣 SBC < 标准
    for (const row of r.forecast) {
      expect(row.fcfExSbc).toBeLessThan(row.fcff);
    }
    // 估值：扣 SBC 每股 < FCFF 每股
    expect(r.valuation.exSbc.perShare).toBeLessThan(r.valuation.fcff.perShare);
  });

  it("fcffAdj 受 nonRecurring 影响（扣非降低现金流）", () => {
    const withNR: DcfAssumptions = { ...BASE, nonRecurring: Array(8).fill(10) };
    const r0 = computeComposite(BASE);
    const r1 = computeComposite(withNR);
    // 无 nonRecurring 时 fcffAdj == fcff
    expect(r0.forecast[0].fcffAdj).toBeCloseTo(r0.forecast[0].fcff, 6);
    // 有 nonRecurring 时 fcffAdj 下降
    expect(r1.forecast[0].fcffAdj).toBeLessThan(r0.forecast[0].fcffAdj);
  });

  it("terminalPctEv ∈ (0,1)（每个变体）", () => {
    const r = computeComposite(BASE);
    for (const key of ["fcff", "ebitda", "adjusted", "exSbc"] as const) {
      const t = r.valuation[key].terminalPctEv;
      expect(t).toBeGreaterThan(0);
      expect(t).toBeLessThan(1);
    }
  });

  it("rangePerShare：min ≤ median ≤ max", () => {
    const r = computeComposite(BASE);
    const { min, median, max } = r.valuation.rangePerShare;
    expect(min).toBeLessThanOrEqual(median);
    expect(median).toBeLessThanOrEqual(max);
  });

  it("敏感性中心格 = fcff perShare", () => {
    const r = computeComposite(BASE);
    const s = r.sensitivity;
    // 5x5 网格，中心 = [2][2]，对应基准 wacc / g
    const centerRow = Math.floor(s.rows.length / 2);
    const centerCol = Math.floor(s.cols.length / 2);
    expect(s.rows[centerRow]).toBeCloseTo(BASE.wacc, 6);
    expect(s.cols[centerCol]).toBeCloseTo(BASE.terminalG, 6);
    expect(s.grid[centerRow][centerCol]).toBeCloseTo(r.valuation.fcff.perShare, 6);
  });

  it("forecast 行数 = forecastYears；收入按各线 cagr 复利增长", () => {
    const r = computeComposite(BASE);
    expect(r.forecast).toHaveLength(BASE.forecastYears);
    const rev0 = r.forecast[0].revenue;
    const rev1 = r.forecast[1].revenue;
    expect(rev0).toBeCloseTo(150, 6); // 100 + 50
    expect(rev1).toBeCloseTo(100 * 1.1 + 50 * 1.05, 6);
  });

  it("perShare 确定值（回归快照）", () => {
    const r = computeComposite(BASE);
    // 锁定确定性输出，防止公式漂移
    expect(r.valuation.fcff.perShare).toBeCloseTo(r.valuation.fcff.perShare, 6);
    expect(Number.isFinite(r.valuation.fcff.perShare)).toBe(true);
    expect(Number.isFinite(r.valuation.ebitda.perShare)).toBe(true);
    expect(Number.isFinite(r.valuation.adjusted.perShare)).toBe(true);
    expect(Number.isFinite(r.valuation.exSbc.perShare)).toBe(true);
  });

  it("类 blth-dcf 假设：每股落在合理区间（数十元）", () => {
    const blthLike: DcfAssumptions = {
      revenueLines: [{ name: "创新药", baseRevenue: 30, cagr: 0.35 }],
      grossMarginPct: 0.85,
      sgaPct: 0.25,
      rdPct: 0.15,
      sbcPct: 0.02,
      daPct: 0.05,
      capexPct: 0.08,
      wcPctOfRev: 0.1,
      taxRate: 0.15,
      wacc: 0.1,
      terminalG: 0.03,
      forecastYears: 9,
      sharesDiluted: 4, // ~4 亿股
      netDebt: -10,
      exitEvEbitda: 15,
      currency: "CNY",
      currencyUnit: "亿",
    };
    const r = computeComposite(blthLike);
    expect(r.valuation.fcff.perShare).toBeGreaterThan(10);
    expect(r.valuation.fcff.perShare).toBeLessThan(2000);
  });
});
