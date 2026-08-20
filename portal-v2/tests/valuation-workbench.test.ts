import { describe, expect, it } from "vitest";
import { computeValuation, defaultInputs } from "@/lib/valuation-workbench/engine";
import { parseValuationRequest } from "@/lib/valuation-workbench/request";

describe("auditable valuation workbench", () => {
  it("reproduces the CXMT V7.4 double-band anchors and preserves failed source checks", () => {
    const result = computeValuation("cxmt-double-band", defaultInputs("cxmt-double-band"));

    expect(result.outputs.cyclePerShare).toBeCloseTo(18.89252, 5);
    expect(result.outputs.paradigmPerShare).toBeCloseTo(24.211203, 5);
    expect(result.outputs.bandLow).toBeLessThanOrEqual(result.outputs.bandHigh);
    expect(result.checks.sourceAnchorReproduced).toBe(true);
    expect(result.checks.sourceMainForecastBalanceSheetPassed).toBe(false);
  });

  it("keeps the two CXMT mechanisms independently scenario-adjustable", () => {
    const defaults = defaultInputs("cxmt-double-band");
    const result = computeValuation("cxmt-double-band", {
      ...defaults,
      cycleFcffScale: 0.9,
      paradigmRevenueScale: 1.1,
    });

    expect(result.outputs.cyclePerShare).toBeLessThan(18.89252);
    expect(result.outputs.paradigmPerShare).toBeGreaterThan(24.211203);
  });

  it("labels and reproduces the Nike case as SOTP rather than inventing a DCF", () => {
    const result = computeValuation("nike-china-sotp", defaultInputs("nike-china-sotp"));

    expect(result.method).toContain("SOTP");
    expect(result.outputs.perShare).toBeCloseTo(77.931034, 5);
    expect(result.checks.sourceMethodIsFullFcffDcf).toBe(false);
  });

  it("runs a finite generic FCFF DCF with an explicit five-year cashflow", () => {
    const result = computeValuation("generic-dcf", defaultInputs("generic-dcf"));

    expect(Number.isFinite(result.outputs.perShare)).toBe(true);
    expect(result.cashflow).toHaveLength(5);
    expect(result.outputs.terminalPctEv).toBeGreaterThan(0);
    expect(result.outputs.terminalPctEv).toBeLessThan(1);
  });

  it("fails closed when WACC is not greater than terminal growth", () => {
    expect(() => computeValuation("generic-dcf", {
      ...defaultInputs("generic-dcf"),
      wacc: 0.02,
      terminalGrowth: 0.03,
    })).toThrow(/WACC/);
  });

  it("rejects unknown profiles at the API boundary", () => {
    expect(() => parseValuationRequest({ profile: "unknown", inputs: {} })).toThrow();
  });

  it("accepts finite numeric scenario inputs at the API boundary", () => {
    expect(parseValuationRequest({
      profile: "cxmt-double-band",
      inputs: { wacc: 0.16, terminalGrowth: 0.025 },
    })).toEqual({
      profile: "cxmt-double-band",
      inputs: { wacc: 0.16, terminalGrowth: 0.025 },
    });
  });

  it("rejects profile inputs outside the declared field bounds", () => {
    expect(() => parseValuationRequest({
      profile: "cxmt-double-band",
      inputs: { wacc: 0.9 },
    })).toThrow(/WACC/);
  });
});
