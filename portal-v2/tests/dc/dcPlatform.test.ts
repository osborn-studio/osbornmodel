import { describe, it, expect } from "vitest";
import { computeModel, PRESET_JAPAN } from "@/lib/dc/dcPlatformModel";

describe("dc-platform-model (Sakura golden)", () => {
  const m = computeModel();
  it("reproduces the deterministic stabilized block exactly", () => {
    expect(m.stabilized.totalMW).toBe(97.6);
    expect(m.stabilized.totalCapex).toBeCloseTo(888.04, 1);
    expect(m.stabilized.totalCapexExclVat).toBeCloseTo(810.33, 1);
  });
  it("reproduces sources & uses (equity/debt) exactly", () => {
    expect(m.sourcesUses.equity).toBeCloseTo(329.29, 1);
    expect(m.sourcesUses.debt).toBeCloseTo(512.93, 1);
    expect(m.sourcesUses.total).toBeCloseTo(888.04, 1);
  });
  it("stabilized revenue/EBITDA = phase sums; exit EV = 12x EBITDA", () => {
    expect(m.stabilized.stabRevenue).toBeCloseTo(193.5, 1);
    expect(m.stabilized.stabEbitda).toBeCloseTo(96.18, 1);
    expect(m.stabilized.exitEv).toBeCloseTo(96.18 * 12, 0);
  });
  it("returns land within documented model-method tolerance", () => {
    expect(m.returns.unleveredMoic).toBeGreaterThan(1.6);
    expect(m.returns.unleveredMoic).toBeLessThan(1.9);
    expect(m.returns.leveredMoic).toBeGreaterThan(2.5);
    expect(m.returns.unleveredIrr).toBeGreaterThan(0.05);
    expect(m.returns.leveredIrr).toBeGreaterThan(m.returns.unleveredIrr);
  });
  it("is config-driven (60% LTV sizes debt off capex)", () => {
    const alt = computeModel({ ltvOnCapex: 0.6, phases: PRESET_JAPAN.phases });
    expect(alt.sourcesUses.debt).toBeCloseTo(alt.sourcesUses.total * 0.6, 1);
  });
});
