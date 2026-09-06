import { expect, it } from "vitest";
import { dcfWorkbook, sensitivityAnalysis, candlestickAnalysis, stockMonitoring } from "../../../lib/finance-lab-v2/calculations";
import { dcfBridgeChecks } from "../../../lib/finance-lab-v2/calculations/dcf";
import { output, syntheticContext } from "../../../lib/finance-lab-v2/calculations/common";

it("retains all 100 maximum-length assumption source IDs without joining them into an oversized scalar", () => {
  const sources = Array.from({ length: 100 }, (_, i) => ({ id: `${String(i).padStart(3, "0")}${"s".repeat(77)}`, label: `Source ${i}`, locator: `Supplied page ${i}` }));
  const result = dcfWorkbook.calculate({ ...dcfWorkbook.sample, sources, assumptionSourceIds: sources.map(s => s.id), cashFlows: [{ ...dcfWorkbook.sample.cashFlows[0], sourceId: sources[0].id }] });
  expect(result.summary.perShare).toBeCloseTo(90, 9);
  expect(result.tables.find(t => t.id === "assumption_sources")?.rows.map(r => r.sourceId)).toEqual(sources.map(s => s.id));
  expect(result.provenance.sources).toEqual(sources);
});

it("evaluates DCF bridge consistency including explicit unit scales, not independent verification", () => {
  const input = { ...dcfWorkbook.sample, shareUnit: "ones" as const, dilutedShares: 10_000_000 };
  const value = { pvExplicit: 100 / 1.1, pvTerminal: 1000 / 1.1, enterpriseValue: 1000, equityValue: 900, perShare: 90 };
  expect(dcfBridgeChecks(input, value).every(c => c.passed)).toBe(true);
  expect(dcfBridgeChecks(input, { ...value, equityValue: 899 }).find(c => c.code === "equity_bridge")?.passed).toBe(false);
  expect(dcfBridgeChecks(input, { ...value, perShare: 900 }).find(c => c.code === "per_share_bridge")?.passed).toBe(false);
  expect(dcfBridgeChecks(input, { ...value, enterpriseValue: 999 }).find(c => c.code === "ev_bridge")?.passed).toBe(false);
});

it.each([NaN, Infinity, -Infinity])("finite_output is enforced by output schema for summary and table values (%s)", value => {
  expect(() => output("test", syntheticContext, { value }, [], [])).toThrow();
  expect(() => output("test", syntheticContext, {}, [{ id: "test", rows: [{ value }] }], [])).toThrow();
});

it("daily OHLC cutoff uses market-local date rather than the timestamp's text prefix", () => {
  // Jan 4 in the supplied offset, but Jan 3 16:30 in New York: Jan 3 is not a completed prior date.
  expect(() => candlestickAnalysis.calculate({ ...candlestickAnalysis.sample, asOf: "2026-01-04T00:30:00+03:00", timezone: "America/New_York" })).toThrow("after_cutoff");
  // Jan 3 in the supplied offset, already Jan 4 in Tokyo: Jan 3 is a completed prior date.
  const result = candlestickAnalysis.calculate({ ...candlestickAnalysis.sample, asOf: "2026-01-03T23:30:00-08:00", timezone: "Asia/Tokyo" });
  expect(result.summary.lastDate).toBe("2026-01-03");
  expect(result.summary.cutoffMarketDate).toBe("2026-01-04");
  expect(result.summary.totalReturn).toBeCloseTo(-.01, 12);
});

it("rejects same-day daily bars because a date-only bar cannot establish its close availability", () => {
  expect(() => candlestickAnalysis.calculate({ ...candlestickAnalysis.sample, asOf: "2026-01-03T23:59:59Z", timezone: "UTC" })).toThrow("after_cutoff");
  expect(candlestickAnalysis.calculate({ ...candlestickAnalysis.sample, asOf: "2026-01-04T00:00:00Z" }).warnings.join(" ")).toContain("strictly before");
});

it("keeps missing-share EV-only and generic sensitivity axes outside the v2 contract", () => {
  const withoutShares: Record<string, unknown> = { ...dcfWorkbook.sample };
  delete withoutShares.dilutedShares;
  expect(() => dcfWorkbook.calculate(withoutShares)).toThrow();
  expect(() => sensitivityAnalysis.calculate({ ...sensitivityAnalysis.sample, netDebtValues: [0, 20] })).toThrow();
  expect(dcfWorkbook.calculate(dcfWorkbook.sample).warnings.join(" ")).toContain("no partial EV-only");
});

it("rejects unsupported EPS/cooldown instructions and discloses the price-only monitoring boundary", () => {
  expect(() => stockMonitoring.calculate({ ...stockMonitoring.sample, rules: [{ id: "eps", type: "eps_below", threshold: 1 }] })).toThrow();
  expect(() => stockMonitoring.calculate({ ...stockMonitoring.sample, rules: [{ ...stockMonitoring.sample.rules[0], cooldownSeconds: 60 }] })).toThrow();
  expect(stockMonitoring.calculate(stockMonitoring.sample).warnings.join(" ")).toContain("no EPS/fundamental rules or cooldown");
});
