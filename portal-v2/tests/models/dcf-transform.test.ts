import { describe, expect, it } from "vitest";
import { buildDraft, draftToFlat } from "@/lib/models/dcf/transform";
import type { DcfResult } from "@/lib/models/dcf/types";
const R: DcfResult = {
  company: "T", currency: "CNY",
  decomposition: { revenueLines: [{ name: "A", baseRevenue: 100, cagr: 0.2 }], costStructure: { grossMarginPct: 0.6, sgaPct: 0.1, rdPct: 0.05, sbcPct: 0.02, daPct: 0.03, capexPct: 0.04, wcPctOfRev: 0.01, taxRate: 0.25 } },
  assumptions: { wacc: 0.09, terminalG: 0.03, forecastYears: 5, sharesDiluted: 10, netDebt: 20, exitEvEbitda: 12, currencyUnit: "亿" },
  forecast: [], valuation: { fcff: {} as any, ebitda: {} as any, adjusted: {} as any, exSbc: {} as any, rangePerShare: { min: 0, median: 0, max: 0 } },
};
describe("dcf transforms (golden)", () => {
  it("buildDraft: percentages ×100 as strings, counts as strings", () => {
    const d = buildDraft(R);
    expect(d.wacc).toBe("9"); expect(d.terminalG).toBe("3"); expect(d.grossMarginPct).toBe("60");
    expect(d.forecastYears).toBe("5"); expect(d.sharesDiluted).toBe("10");
    expect(d.lines).toEqual([{ name: "A", baseRevenue: "100", cagr: "20" }]);
  });
  it("draftToFlat: strings back to numbers, percentages ÷100, blanks→0", () => {
    const flat = draftToFlat(buildDraft(R), R);
    expect(flat.wacc).toBeCloseTo(0.09); expect(flat.grossMarginPct).toBeCloseTo(0.6);
    expect(flat.forecastYears).toBe(5); expect(flat.currencyUnit).toBe("亿"); expect(flat.currency).toBe("CNY");
    expect(flat.revenueLines).toEqual([{ name: "A", baseRevenue: 100, cagr: 0.2 }]);
  });
  it("draftToFlat: empty line name → 未命名, non-numeric → 0", () => {
    const d = buildDraft(R); d.lines[0].name = "  "; d.wacc = "abc";
    const flat = draftToFlat(d, R);
    expect(flat.revenueLines[0].name).toBe("未命名"); expect(flat.wacc).toBe(0);
  });
});
