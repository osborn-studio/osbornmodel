import { expect, it } from "vitest";
import { dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, macroTracker, stockMonitoring } from "../../../lib/finance-lab-v2/calculations";

it("DCF explicitly converts share units without implicit FX", () => {
  expect(dcfWorkbook.calculate({ ...dcfWorkbook.sample, shareUnit: "ones", dilutedShares: 10_000_000 }).summary.perShare).toBeCloseTo(90, 9);
  expect(() => dcfWorkbook.calculate({ ...dcfWorkbook.sample, cashFlows: [{ ...dcfWorkbook.sample.cashFlows[0], currency: "EUR" }] })).toThrow();
});
it("negative FCFF remains negative and carries a limitation", () => {
  const r = dcfWorkbook.calculate({ ...dcfWorkbook.sample, cashFlows: [{ ...dcfWorkbook.sample.cashFlows[0], fcff: -100 }] });
  expect(r.summary.enterpriseValue).toBeCloseTo(-1000, 9);
  expect(r.warnings.join(" ")).toContain("Negative FCFF");
});
it("one available return cannot estimate sample volatility", () => {
  const input = structuredClone(candlestickAnalysis.sample); input.bars = input.bars.slice(1);
  expect(candlestickAnalysis.calculate(input).summary.periodReturnSampleVolatility).toBeNull();
});
it("rejects future bars and unsupported timezone", () => {
  expect(() => candlestickAnalysis.calculate({ ...candlestickAnalysis.sample, asOf: "2025-01-01T00:00:00Z" })).toThrow();
  expect(() => candlestickAnalysis.calculate({ ...candlestickAnalysis.sample, timezone: "made_up_zone" })).toThrow();
});
it("requires the initial-release macro vintage for a surprise", () => {
  const input = structuredClone(macroTracker.sample); input.observations = [input.observations[1]];
  input.observations[0].consensus = { value: 2.8, asOf: "2026-01-01T00:00:00Z", sourceId: "synthetic" };
  expect(macroTracker.calculate(input).tables[0].rows[0]).toMatchObject({ revision: null, surprise: null, surpriseStatus: "initial_release_missing" });
});
it("rejects incompatible macro units within one observation period", () => {
  const input = structuredClone(macroTracker.sample); input.observations[1].unit = "index_points";
  expect(() => macroTracker.calculate(input)).toThrow("incompatible_vintage_basis");
});
it("computes macro trend from latest vintages and keeps bases separate", () => {
  const input = structuredClone(macroTracker.sample);
  input.observations.push({ ...input.observations[1], observationDate: "2026-02-28", releaseAt: "2026-03-01T13:30:00Z", value: 3.5 });
  expect(macroTracker.calculate(input).tables[2].rows[0].latestVintageLevelChange).toBeCloseTo(.4, 9);
  input.observations[2].seasonalBasis = "seasonally_adjusted";
  const trends = macroTracker.calculate(input).tables[2].rows;
  expect(trends).toHaveLength(2); expect(trends.every(r => r.latestVintageLevelChange === null)).toBe(true);
});
it("rejects macro timestamps past the explicit data cutoff", () => {
  expect(() => macroTracker.calculate({ ...macroTracker.sample, asOf: "2026-02-15T00:00:00Z" })).toThrow("after_cutoff");
});
it("monitor equality is not a crossing; subsequent move above is", () => {
  const input = structuredClone(stockMonitoring.sample); input.points[1].price = 105; input.points[2].price = 106;
  expect(stockMonitoring.calculate(input).tables[0].rows.map(r => r.status)).toEqual(["insufficient_data", "not_fired", "fired"]);
});
it("timestamp aliases are duplicate instants and missing previous data is explicit", () => {
  const input = structuredClone(stockMonitoring.sample); input.points[1].at = "2026-01-01T08:00:00-08:00";
  expect(() => stockMonitoring.calculate(input)).toThrow("duplicate_point_timestamp");
  expect(stockMonitoring.calculate({ ...input, points: [input.points[0]] }).summary.insufficientDataEvents).toBe(1);
});
for (const skill of [dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, macroTracker, stockMonitoring]) {
  it(`${skill.id} calculate is pure and can be passed as an unbound function`, () => {
    const calculate = skill.calculate;
    expect(calculate(skill.sample)).toEqual(skill.calculate(skill.sample));
  });
  it(`${skill.id} rejects unknown source references and duplicate source IDs`, () => {
    const input = structuredClone(skill.sample);
    const context = "base" in input ? input.base : input;
    context.sources = [{ id: "other", label: "Other supplied document", locator: "page 1" }];
    expect(() => skill.calculate(input)).toThrow("unknown_source_id");
    context.sources = [context.sources[0], context.sources[0]];
    expect(() => skill.calculate(input)).toThrow("duplicate_source_id");
  });
}
it("rejects non-finite numeric inputs", () => {
  for (const value of [NaN, Infinity, -Infinity]) expect(() => dcfWorkbook.calculate({ ...dcfWorkbook.sample, netDebt: value })).toThrow();
});
