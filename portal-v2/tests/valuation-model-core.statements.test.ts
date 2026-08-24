/**
 * WP-23（0.10.0）：真·三表 roll-forward 黄金 / 不变量 / 性质测试。
 *
 * 覆盖：
 *  - 默认向量三表日程黄金值（钉住 roll-forward 行为，防行间公式漂移）；
 *  - 性质测试（确定性伪随机 assumption 向量）：逐期配平、PP&E / 营运资本 /
 *    留存收益 / 现金各科目独立滚存、现金桥闭合；
 *  - statement 模式与 assumption 模式同构：等价输入产出同一套三表日程；
 *  - 敏感性矩阵边界：坐标被 clamp 在声明边界内、WACC≤g 格点为 null、
 *    基准格 = 本次运行每股价值、对合法基础输入不崩溃（边界 fuzz）。
 */
import { describe, expect, it } from "vitest";
import {
  computeValuationModelCore,
  buildValuationSensitivityGrid,
  WACC_BOUNDS,
  TERMINAL_GROWTH_BOUNDS,
  VALUATION_MODEL_CORE_DEFAULTS,
  type ValuationModelCoreResult,
} from "@/lib/engine/models/valuation-model-core/compute";

function compute(vec: Record<string, unknown>): ValuationModelCoreResult {
  return computeValuationModelCore(vec as never) as ValuationModelCoreResult;
}

describe("0.10.0 三表日程 — 默认向量黄金值", () => {
  const r = compute({ ...VALUATION_MODEL_CORE_DEFAULTS });

  it("资产负债表 roll-forward 黄金值（期初 100/500/40/200/440；引擎实测钉住）", () => {
    const golden = [
      [260.4, 510.8, 41.6, 812.8, 200, 612.8],
      [433.632, 522.464, 43.328, 999.424, 200, 799.424],
      [620.72256, 535.06112, 45.19424, 1200.97792, 200, 1000.97792],
      [822.7803648, 548.6660096, 47.2097792, 1418.6561536, 200, 1218.6561536],
      [1041.002793984, 563.359290368, 49.386561536, 1653.748645888, 200, 1453.748645888],
    ];
    r.schedules.balance.forEach((row, t) => {
      const fields = [row.cash, row.ppe, row.workingCapital, row.assets, row.debt, row.equity];
      fields.forEach((value, j) => expect(value, `t${t} f${j}`).toBeCloseTo(golden[t][j], 6));
    });
  });

  it("现金流量表首年黄金值（NI + D&A − ΔWC − CapEx = FCFF，无循环贷记）", () => {
    const first = r.schedules.cashFlow[0];
    expect(first.netIncome).toBeCloseTo(172.8, 9);
    expect(first.da).toBeCloseTo(43.2, 9);
    expect(first.capex).toBeCloseTo(54, 9);
    expect(first.deltaWc).toBeCloseTo(1.6, 9);
    expect(first.fcff).toBeCloseTo(160.4, 9);
    expect(first.revolverDraw).toBe(0);
    expect(first.cashSweep).toBe(0);
    expect(first.endingCash).toBeCloseTo(260.4, 9);
  });

  it("期末现金输出与日程一致", () => {
    expect(r.outputs.endingCash).toBeCloseTo(r.schedules.balance.at(-1)!.cash, 5); // 输出按 1e-6 舍入
  });
});

describe("0.10.0 三表日程 — 性质测试（确定性伪随机 assumption 向量）", () => {
  // 线性同余伪随机（固定种子，测试可复现）。
  let seed = 20260820;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  const vectors: Record<string, unknown>[] = [];
  for (let i = 0; i < 25; i += 1) {
    const openingCash = 50 + rand() * 300;
    const openingPpe = 100 + rand() * 800;
    const openingWc = 0 + rand() * 120;
    const netDebt = -150 + rand() * 500;
    const wacc = 0.06 + rand() * 0.2;
    const g = -0.05 + rand() * 0.08;
    vectors.push({
      ...VALUATION_MODEL_CORE_DEFAULTS,
      openingCash, openingPpe, openingWorkingCapital: openingWc, netDebt,
      // 期初权益按配平等式取值（引擎要求期初配平，这是合法输入空间）。
      openingEquity: openingCash + openingPpe + openingWc - (netDebt + openingCash),
      wacc: Math.round(wacc * 1000) / 1000,
      terminalGrowth: Math.round(g * 1000) / 1000,
      revenueGrowth: -0.5 + rand() * 1.2,
      grossMargin: 0.15 + rand() * 0.5,
      opexRatio: 0.05 + rand() * 0.2,
      forecastYears: 3 + Math.floor(rand() * 12),
    });
  }

  it("每个向量：逐期配平（资产侧与负债权益侧独立累计后相等）且偏差输出为 0", () => {
    for (const [i, vec] of vectors.entries()) {
      const r = compute(vec);
      for (const row of r.schedules.balance) {
        expect(row.assets, `vec ${i}`).toBeCloseTo(row.cash + row.ppe + row.workingCapital, 9);
        expect(row.liabilitiesAndEquity, `vec ${i}`).toBeCloseTo(row.debt + row.equity, 9);
        expect(row.assets, `vec ${i}`).toBeCloseTo(row.liabilitiesAndEquity, 9);
      }
      expect(r.outputs.balanceSheetDelta === 0, `vec ${i}`).toBe(true);
    }
  });

  it("每个向量：PP&E / 营运资本 / 留存收益 / 现金逐期独立滚存", () => {
    for (const [i, vec] of vectors.entries()) {
      const r = compute(vec);
      let ppe = Number(vec.openingPpe);
      let wc = Number(vec.openingWorkingCapital);
      let equity = Number(vec.openingEquity);
      let cash = Number(vec.openingCash);
      let debt = Number(vec.netDebt) + Number(vec.openingCash);
      r.schedules.cashFlow.forEach((row, t) => {
        ppe += row.capex - row.da;
        wc += row.deltaWc;
        equity += row.netIncome;
        cash += row.netChangeInCash;
        debt += row.revolverDraw - row.cashSweep;
        expect(r.schedules.balance[t].ppe, `vec ${i} t${t}`).toBeCloseTo(ppe, 9);
        expect(r.schedules.balance[t].workingCapital, `vec ${i} t${t}`).toBeCloseTo(wc, 9);
        expect(r.schedules.balance[t].equity, `vec ${i} t${t}`).toBeCloseTo(equity, 9);
        expect(r.schedules.balance[t].cash, `vec ${i} t${t}`).toBeCloseTo(cash, 9);
        expect(r.schedules.balance[t].debt, `vec ${i} t${t}`).toBeCloseTo(debt, 9);
        // 循环贷记性质：现金被 floor 到 ≥0，提取额 = 现金缺口。
        expect(r.schedules.balance[t].cash, `vec ${i} t${t}`).toBeGreaterThanOrEqual(0);
        expect(row.revolverDraw).toBe(Math.max(0, -(cash - row.netChangeInCash + row.fcff)));
      });
    }
  });

  it("每个向量：现金桥闭合（期末现金 = 期初 + ΣFCFF + Σrevolver − Σsweep）", () => {
    for (const [i, vec] of vectors.entries()) {
      const r = compute(vec);
      const totalFcff = r.schedules.cashFlow.reduce((a, row) => a + row.fcff, 0);
      const totalRevolver = r.schedules.cashFlow.reduce((a, row) => a + row.revolverDraw, 0);
      const totalSweep = r.schedules.cashFlow.reduce((a, row) => a + row.cashSweep, 0);
      expect(r.outputs.endingCash, `vec ${i}`).toBeCloseTo(
        Number(vec.openingCash) + totalFcff + totalRevolver - totalSweep, 5, // 输出按 1e-6 舍入
      );
      expect(r.outputs.cashBridgeDelta === 0, `vec ${i}`).toBe(true);
    }
  });
});

describe("0.10.0 statement 模式 — 与 assumption 模式同构", () => {
  it("等价输入（assumption 派生六序列）产出同一套三表日程", () => {
    const a = compute({ ...VALUATION_MODEL_CORE_DEFAULTS });
    const derive = (key: string) => a.schedules.income.map((row) => Number(row[key as keyof typeof row]).toFixed(6)).join("; ");
    const s = compute({
      ...VALUATION_MODEL_CORE_DEFAULTS,
      mode: "statement",
      statementFcff: a.schedules.income.map((row) => row.fcff.toFixed(6)).join("; "),
      statementRevenue: derive("revenue"),
      statementEbit: derive("ebit"),
      statementDa: derive("da"),
      statementCapex: derive("capex"),
      statementDeltaWc: derive("deltaWc"),
    });
    // 六序列以 6 位小数序列化，存在 ≤1e-6 舍入：逐字段比较而非逐位。
    expect(s.schedules.balance).toHaveLength(a.schedules.balance.length);
    s.schedules.balance.forEach((row, t) => {
      expect(row.assets).toBeCloseTo(a.schedules.balance[t].assets, 5);
      expect(row.debt).toBeCloseTo(a.schedules.balance[t].debt, 5);
      expect(row.equity).toBeCloseTo(a.schedules.balance[t].equity, 5);
    });
    expect(s.schedules.cashFlow).toHaveLength(a.schedules.cashFlow.length);
    s.schedules.cashFlow.forEach((row, t) => {
      expect(row.fcff).toBeCloseTo(a.schedules.cashFlow[t].fcff, 5);
      expect(row.endingCash).toBeCloseTo(a.schedules.cashFlow[t].endingCash, 5);
    });
    expect(s.schedules.income).toHaveLength(a.schedules.income.length);
    s.schedules.income.forEach((row, t) => {
      expect(row.revenue).toBeCloseTo(a.schedules.income[t].revenue, 5);
      expect(row.fcff).toBeCloseTo(a.schedules.income[t].fcff, 5);
    });
    for (const [key, value] of Object.entries(s.outputs)) {
      expect(value, key).toBeCloseTo(a.outputs[key as keyof typeof a.outputs], 5);
    }
    expect(s.schedules.statementFcffMaxDeviation).toBeLessThanOrEqual(1e-4); // 六位小数序列化舍入
  });

  it("statement 模式勾稽残差进入日程（供审计观测）", () => {
    const s = compute({ ...VALUATION_MODEL_CORE_DEFAULTS, mode: "statement" });
    expect(s.schedules.statementFcffMaxDeviation).toBeLessThanOrEqual(0.05);
  });
});

describe("0.10.0 敏感性矩阵 — 边界与不崩溃", () => {
  const fcff = [160.4, 173.232, 187.08864, 202.0557312, 218.220390];

  it("默认基础输入：坐标在声明边界内，基准格 = 运行 perShare，非空格均为有限数", () => {
    const r = compute({ ...VALUATION_MODEL_CORE_DEFAULTS });
    const grid = r.sensitivity[0];
    for (const wacc of grid.rows) {
      expect(wacc).toBeGreaterThanOrEqual(WACC_BOUNDS.min);
      expect(wacc).toBeLessThanOrEqual(WACC_BOUNDS.max);
    }
    for (const g of grid.cols) {
      expect(g).toBeGreaterThanOrEqual(TERMINAL_GROWTH_BOUNDS.min);
      expect(g).toBeLessThanOrEqual(TERMINAL_GROWTH_BOUNDS.max);
    }
    expect(grid.values[grid.baseRowIndex ?? 2][grid.baseColIndex ?? 2]).toBe(r.outputs.perShare);
    for (const row of grid.values) {
      for (const cell of row) {
        if (cell !== null) expect(Number.isFinite(cell)).toBe(true);
      }
    }
  });

  it("WACC 贴近 g（5% vs 4%）：WACC ≤ g 的格点为 null（下边界附近）", () => {
    const grid = buildValuationSensitivityGrid(fcff, 0.05, 0.04, 100, 100);
    const nulls = grid.values.flat().filter((v) => v === null).length;
    expect(nulls).toBeGreaterThan(0);
    // 每个非空格都满足 WACC > g。
    grid.rows.forEach((wacc, i) => {
      grid.cols.forEach((g, j) => {
        if (grid.values[i][j] !== null) expect(wacc > g).toBe(true);
      });
    });
  });

  it("上边界：WACC=0.5（声明 max）时负偏移被 clamp，全部行 ≤ 0.5 且 > 0", () => {
    const grid = buildValuationSensitivityGrid(fcff, 0.5, 0.025, 100, 100);
    expect(grid.rows.every((w) => w <= 0.5 && w > 0)).toBe(true);
    expect(grid.rows).toContain(0.5);
    for (const cell of grid.values.flat()) {
      if (cell !== null) expect(Number.isFinite(cell)).toBe(true);
    }
  });

  it("下边界：WACC=0.001（声明 min）、g=-0.1（声明 min）时不崩溃且坐标在界内", () => {
    const grid = buildValuationSensitivityGrid(fcff, 0.001, -0.1, 100, 100);
    expect(grid.rows.every((w) => w >= 0.001 && w <= 0.5)).toBe(true);
    expect(grid.cols.every((g) => g >= -0.1 && g <= 0.1)).toBe(true);
    // WACC 行会 clamp 到下界附近；部分格点 WACC ≤ g → null，其余有限。
    for (const cell of grid.values.flat()) {
      if (cell !== null) expect(Number.isFinite(cell)).toBe(true);
    }
  });

  it("对任意合法基础输入不崩溃（边界 fuzz：全量 compute 含矩阵构建）", () => {
    // 合法输入空间（均满足 WACC > g 与声明边界）。
    const bases = [
      { wacc: 0.5, terminalGrowth: 0.09 },
      { wacc: 0.5, terminalGrowth: -0.1 },
      { wacc: 0.05, terminalGrowth: 0.049 },
      { wacc: 0.03, terminalGrowth: 0.0299 },
      { wacc: 0.2, terminalGrowth: 0.099 },
      { wacc: 0.001, terminalGrowth: 0.0009 },
      { wacc: 0.001, terminalGrowth: -0.1 },
    ];
    for (const [i, base] of bases.entries()) {
      expect(() => compute({ ...VALUATION_MODEL_CORE_DEFAULTS, ...base }), `base ${i}`).not.toThrow();
      const r = compute({ ...VALUATION_MODEL_CORE_DEFAULTS, ...base });
      expect(r.sensitivity[0].values.flat().every((v) => v === null || Number.isFinite(v))).toBe(true);
    }
  });
});
