import { describe, expect, it } from "vitest";
import { dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, macroTracker, stockMonitoring } from "../../../lib/finance-lab-v2/calculations";

const copy = <T>(value: T): T => structuredClone(value);

describe("equity.dcf-workbook independent end-year goldens", () => {
  it("values a constant 100 perpetuity at 10%, bridges net debt and shares", () => {
    const r = dcfWorkbook.calculate(dcfWorkbook.sample);
    expect(r.summary.enterpriseValue).toBeCloseTo(1000, 9);
    expect(r.summary.equityValue).toBeCloseTo(900, 9);
    expect(r.summary.perShare).toBeCloseTo(90, 9);
  });
  it("values explicit 110,121 and zero-growth terminal with negative net debt", () => {
    const input = { ...copy(dcfWorkbook.sample), cashFlows: [
      { year: 2027, fcff: 110, sourceId: "synthetic" },
      { year: 2028, fcff: 121, sourceId: "synthetic" },
    ], netDebt: -50 };
    // PV explicit = 100+100; PV terminal = (121/.1)/1.21 =1000.
    expect(dcfWorkbook.calculate(input).summary.perShare).toBeCloseTo(125, 9);
  });
  it("rejects WACC equal to growth", () => {
    expect(() => dcfWorkbook.calculate({ ...dcfWorkbook.sample, terminalGrowth: .1 })).toThrow();
  });
  it("rejects zero diluted shares and nonconsecutive forecast years", () => {
    expect(() => dcfWorkbook.calculate({ ...dcfWorkbook.sample, dilutedShares: 0 })).toThrow();
    expect(() => dcfWorkbook.calculate({ ...dcfWorkbook.sample, cashFlows: [
      { year: 2027, fcff: 100, sourceId: "synthetic" }, { year: 2029, fcff: 100, sourceId: "synthetic" },
    ] })).toThrow();
  });
  it("higher WACC reduces positive-cash-flow valuation", () => {
    expect(dcfWorkbook.calculate({ ...dcfWorkbook.sample, wacc: .2 }).summary.perShare).toBeCloseTo(40, 9);
  });
});

describe("finance.sensitivity-analysis independent grid goldens", () => {
  it("baseline is 90 and 20% discount gives 40", () => {
    const input = { ...copy(sensitivityAnalysis.sample), waccValues: [.1, .2], growthValues: [0] };
    const rows = sensitivityAnalysis.calculate(input).tables[0].rows;
    expect(rows[0].perShare).toBeCloseTo(90, 9);
    expect(rows[1].perShare).toBeCloseTo(40, 9);
  });
  it("5% growth at 10% WACC yields 190 per share", () => {
    // 100/1.1 + (105/.05)/1.1 = 2000 EV.
    const input = { ...copy(sensitivityAnalysis.sample), waccValues: [.1], growthValues: [.05] };
    expect(sensitivityAnalysis.calculate(input).tables[0].rows[0].perShare).toBeCloseTo(190, 9);
  });
  it("invalid Gordon region is null with reason, not zero", () => {
    const input = { ...copy(sensitivityAnalysis.sample), waccValues: [.1], growthValues: [.1] };
    expect(sensitivityAnalysis.calculate(input).tables[0].rows[0]).toMatchObject({ perShare: null, reason: "wacc_not_above_growth" });
  });
  it("rejects excessive grid and unsupported variables", () => {
    expect(() => sensitivityAnalysis.calculate({ ...sensitivityAnalysis.sample, waccValues: Array(26).fill(.1) })).toThrow();
    expect(() => sensitivityAnalysis.calculate({ ...sensitivityAnalysis.sample, variable: "tax" })).toThrow();
  });
  it("changing net debt shifts every cell by debt/shares", () => {
    const original = sensitivityAnalysis.calculate(sensitivityAnalysis.sample).tables[0].rows;
    const changed = sensitivityAnalysis.calculate({ ...sensitivityAnalysis.sample, base: { ...sensitivityAnalysis.sample.base, netDebt: 200 } }).tables[0].rows;
    original.forEach((row, i) => { if (row.perShare !== null) expect(changed[i].perShare).toBeCloseTo(Number(row.perShare) - 10, 9); });
  });
});

describe("equity.candlestick-analysis independent ordered-series goldens", () => {
  it("sorts dates, calculates +10% then -10%, MA2 104.5 and 10% drawdown", () => {
    const r = candlestickAnalysis.calculate(candlestickAnalysis.sample);
    expect(r.summary.totalReturn).toBeCloseTo(-.01, 9);
    expect(r.summary.maxDrawdown).toBeCloseTo(.1, 9);
    expect(r.summary.periodReturnSampleVolatility).toBeCloseTo(Math.sqrt(.02), 9);
    expect(r.tables[0].rows[2].movingAverage).toBe(104.5);
    expect(r.tables[0].rows[0].date).toBe("2026-01-01");
  });
  it("constant closes have zero return, drawdown and volatility", () => {
    const input = copy(candlestickAnalysis.sample);
    input.bars = input.bars.map(bar => ({ ...bar, open: 100, high: 101, low: 99, close: 100 }));
    expect(candlestickAnalysis.calculate(input).summary).toMatchObject({ totalReturn: 0, maxDrawdown: 0, periodReturnSampleVolatility: 0 });
  });
  it("rejects inconsistent OHLC", () => {
    const input = copy(candlestickAnalysis.sample); input.bars[0].high = 1;
    expect(() => candlestickAnalysis.calculate(input)).toThrow();
  });
  it("rejects duplicate and impossible dates", () => {
    const input = copy(candlestickAnalysis.sample); input.bars[0].date = input.bars[1].date;
    expect(() => candlestickAnalysis.calculate(input)).toThrow();
    input.bars[0].date = "2026-02-30";
    expect(() => candlestickAnalysis.calculate(input)).toThrow();
  });
  it("perturbing the latest close changes the return", () => {
    const input = copy(candlestickAnalysis.sample);
    input.bars.find(b => b.date === "2026-01-03")!.close = 100;
    expect(candlestickAnalysis.calculate(input).summary.totalReturn).toBe(0);
  });
});

describe("finance.macro-tracker vintage eligibility goldens", () => {
  it("retains 3.0 to 3.1 revision and prerelease 2.8 consensus", () => {
    const r = macroTracker.calculate(macroTracker.sample);
    expect(r.tables[0].rows[0].revision).toBeCloseTo(.1, 9);
    expect(r.tables[0].rows[0].surprise).toBeCloseTo(.2, 9);
    expect(r.tables[1].rows).toHaveLength(2);
  });
  it("records downward revision without inventing missing consensus", () => {
    const input = copy(macroTracker.sample); input.observations[1].value = 2.5;
    delete input.observations[0].consensus;
    const row = macroTracker.calculate(input).tables[0].rows[0];
    expect(row.revision).toBe(-.5); expect(row.surprise).toBeNull();
  });
  it("rejects duplicate vintages and pre-release observations", () => {
    const input = copy(macroTracker.sample); input.observations[1].vintageAt = input.observations[0].vintageAt;
    expect(() => macroTracker.calculate(input)).toThrow();
    input.observations[1].vintageAt = "2026-01-01T00:00:00Z";
    expect(() => macroTracker.calculate(input)).toThrow();
  });
  it("does not use after-release consensus", () => {
    const input = copy(macroTracker.sample); input.observations[0].consensus!.asOf = "2026-02-02T00:00:00Z";
    const row = macroTracker.calculate(input).tables[0].rows[0];
    expect(row.surprise).toBeNull(); expect(row.surpriseStatus).toBe("consensus_not_prerelease");
  });
  it("new latest vintage changes revision, not initial surprise", () => {
    const input = copy(macroTracker.sample); input.observations[1].value = 3.4;
    const row = macroTracker.calculate(input).tables[0].rows[0];
    expect(row.revision).toBeCloseTo(.4, 9); expect(row.surprise).toBeCloseTo(.2, 9);
  });
});

describe("equity.stock-monitoring deterministic on-demand goldens", () => {
  it("crosses 105 once and provides source evidence", () => {
    const r = stockMonitoring.calculate(stockMonitoring.sample);
    expect(r.summary.firedEvents).toBe(1);
    expect(r.tables[0].rows.map(r => r.status)).toEqual(["insufficient_data", "fired", "not_fired"]);
    expect(r.tables[0].rows[1].sourceId).toBe("synthetic");
    expect(r.summary.notificationAction).toBe("none");
  });
  it("return-below rule fires at -10%, not +10%", () => {
    const input = { ...copy(stockMonitoring.sample), rules: [{ id: "drop", type: "return_below" as const, threshold: -.05 }] };
    expect(stockMonitoring.calculate(input).tables[0].rows.map(r => r.status)).toEqual(["insufficient_data", "not_fired", "fired"]);
  });
  it("rejects duplicate timestamps", () => {
    const input = copy(stockMonitoring.sample); input.points[1].at = input.points[0].at;
    expect(() => stockMonitoring.calculate(input)).toThrow();
  });
  it("rejects zero price and unsupported rule types", () => {
    const input = copy(stockMonitoring.sample); input.points[0].price = 0;
    expect(() => stockMonitoring.calculate(input)).toThrow();
    expect(() => stockMonitoring.calculate({ ...stockMonitoring.sample, rules: [{ id: "x", type: "trade", threshold: 1 }] })).toThrow();
  });
  it("raising threshold removes crossing and replays identically", () => {
    const input = { ...copy(stockMonitoring.sample), rules: [{ id: "up", type: "crosses_above" as const, threshold: 200 }] };
    expect(stockMonitoring.calculate(input).summary.firedEvents).toBe(0);
    expect(stockMonitoring.calculate(input)).toEqual(stockMonitoring.calculate(input));
  });
});

for (const skill of [dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, macroTracker, stockMonitoring]) {
  it(`${skill.id} is bounded, source-referenced, deterministic and JSON safe`, () => {
    const result = skill.calculate(skill.sample);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    expect(result).toEqual(skill.calculate(skill.sample));
    expect(result.version).toBe("2.0.0");
    expect(result.provenance.inputMode).toBe("synthetic");
    expect(() => skill.calculate({ ...skill.sample, arbitraryUnknownField: true })).toThrow();
  });
}
