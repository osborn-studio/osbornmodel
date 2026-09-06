import { z } from "zod";
import { boundedNumber, contextShape, output, positiveNumber, sourceId, syntheticContext, validateSources } from "./common";

const wacc = z.number().finite().min(.0001).max(1);
const growth = z.number().finite().min(-.5).max(.5);
export const dcfInputSchema = z.object({
  ...contextShape,
  currency: z.string().regex(/^[A-Z]{3}$/),
  monetaryUnit: z.enum(["ones", "thousands", "millions", "billions"]),
  shareUnit: z.enum(["ones", "thousands", "millions", "billions"]),
  valuationYear: z.number().int().min(1900).max(2200),
  convention: z.literal("end_year"),
  cashFlows: z.array(z.object({ year: z.number().int().min(1901).max(2230), fcff: boundedNumber, sourceId }).strict()).min(1).max(30),
  wacc, terminalGrowth: growth,
  netDebt: boundedNumber,
  dilutedShares: positiveNumber,
  assumptionSourceIds: z.array(sourceId).min(1).max(100),
}).strict().superRefine((input, ctx) => {
  if (input.wacc - input.terminalGrowth < 1e-8) ctx.addIssue({ code: "custom", path: ["terminalGrowth"], message: "wacc_not_above_growth: spread must be at least 1e-8" });
  input.cashFlows.forEach((flow, index) => {
    if (flow.year !== input.valuationYear + index + 1) ctx.addIssue({ code: "custom", path: ["cashFlows", index, "year"], message: "Forecast must start one year after valuationYear and contain consecutive annual periods" });
  });
});
export type DcfInput = z.infer<typeof dcfInputSchema>;
const unitScale = { ones: 1, thousands: 1e3, millions: 1e6, billions: 1e9 };

/** Arithmetic consistency checks only; these do not independently verify supplied assumptions. */
export function dcfBridgeChecks(input: DcfInput, value: { pvExplicit: number; pvTerminal: number; enterpriseValue: number; equityValue: number; perShare: number }) {
  const matches = (actual: number, expected: number) => Number.isFinite(actual) && Number.isFinite(expected) && Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(actual), Math.abs(expected));
  return [
    { code: "ev_bridge", passed: matches(value.enterpriseValue, value.pvExplicit + value.pvTerminal), detail: "Arithmetic consistency: EV = PV of explicit FCFF + PV of terminal value; not independent financial verification." },
    { code: "equity_bridge", passed: matches(value.equityValue, value.enterpriseValue - input.netDebt), detail: "Arithmetic consistency: equity = enterprise value minus supplied net debt." },
    { code: "per_share_bridge", passed: matches(value.perShare, value.equityValue * unitScale[input.monetaryUnit] / (input.dilutedShares * unitScale[input.shareUnit])), detail: "Arithmetic consistency: per-share value uses supplied diluted shares and explicit monetary/share unit scales." },
  ];
}

/** Supplied FCFF; all cash flows and the Gordon terminal value discounted at year-end. */
function valueDcf(input: DcfInput, discount = input.wacc, terminalGrowth = input.terminalGrowth) {
  const forecast = input.cashFlows.map((flow, i) => {
    const discountFactor = (1 + discount) ** -(i + 1);
    return { ...flow, discountFactor, presentValue: flow.fcff * discountFactor };
  });
  const pvExplicit = forecast.reduce((sum, row) => sum + row.presentValue, 0);
  const terminalValue = input.cashFlows.at(-1)!.fcff * (1 + terminalGrowth) / (discount - terminalGrowth);
  const pvTerminal = terminalValue * forecast.at(-1)!.discountFactor;
  const enterpriseValue = pvExplicit + pvTerminal;
  const equityValue = enterpriseValue - input.netDebt;
  const perShare = equityValue * unitScale[input.monetaryUnit] / (input.dilutedShares * unitScale[input.shareUnit]);
  return { forecast, pvExplicit, terminalValue, pvTerminal, enterpriseValue, equityValue, perShare };
}

const dcfSample: DcfInput = {
  ...syntheticContext, currency: "USD", monetaryUnit: "millions", shareUnit: "millions",
  valuationYear: 2026, convention: "end_year", cashFlows: [{ year: 2027, fcff: 100, sourceId: "synthetic" }],
  wacc: .1, terminalGrowth: 0, netDebt: 100, dilutedShares: 10, assumptionSourceIds: ["synthetic"],
};
function checkSources(input: DcfInput) { validateSources(input, [...input.cashFlows.map(f => f.sourceId), ...input.assumptionSourceIds]); }
const limitations = [
  "Supplied annual FCFF only: no operating forecast, SBC/adjusted/exit-multiple variants or native XLSX workbook.",
  "End-year convention; valuationYear is the t=0 year-end. Net debt = debt less cash (negative net debt increases equity). FCFF/net debt use monetaryUnit; shares use shareUnit. Per-share result is currency units.",
  "WACC and growth are decimal rates, held constant. No FX conversion or validation of economic forecast credibility.",
  "Positive diluted shares are required for the entire run; no partial EV-only result when shares are missing or invalid.",
];
export const dcfWorkbook = {
  id: "equity.dcf-workbook", version: "2.0.0", inputSchema: dcfInputSchema, sample: dcfSample,
  calculate(raw: unknown) {
    const input = dcfInputSchema.parse(raw); checkSources(input);
    const { forecast, ...valuation } = valueDcf(input);
    return output("equity.dcf-workbook", input, { ...valuation, currency: input.currency, monetaryUnit: input.monetaryUnit, shareUnit: input.shareUnit, convention: input.convention }, [
      { id: "forecast", rows: forecast },
      { id: "assumptions", rows: [{ wacc: input.wacc, terminalGrowth: input.terminalGrowth, netDebt: input.netDebt, dilutedShares: input.dilutedShares, valuationYear: input.valuationYear }] },
      { id: "assumption_sources", rows: input.assumptionSourceIds.map(id => ({ sourceId: id })) },
    ], [...limitations, ...(input.cashFlows.some(f => f.fcff < 0) ? ["Negative FCFF is retained; negative terminal value/enterprise value is not a meaningful going-concern price target."] : [])], dcfBridgeChecks(input, valuation));
  },
};

export const sensitivityInputSchema = z.object({
  base: dcfInputSchema,
  waccValues: z.array(wacc).min(1).max(25),
  growthValues: z.array(growth).min(1).max(25),
}).strict().superRefine((input, ctx) => {
  if (new Set(input.waccValues).size !== input.waccValues.length || new Set(input.growthValues).size !== input.growthValues.length) ctx.addIssue({ code: "custom", message: "Grid axes must not contain duplicate values" });
});
export const sensitivityAnalysis = {
  id: "finance.sensitivity-analysis", version: "2.0.0", inputSchema: sensitivityInputSchema,
  sample: { base: dcfSample, waccValues: [.08, .1, .12], growthValues: [0, .02] },
  calculate(raw: unknown) {
    const input = sensitivityInputSchema.parse(raw); checkSources(input.base);
    const baseline = valueDcf(input.base);
    const rows = input.waccValues.flatMap(w => input.growthValues.map(g => {
      if (w - g < 1e-8) return { wacc: w, terminalGrowth: g, perShare: null, enterpriseValue: null, equityValue: null, deltaFromBase: null, isBaseline: false, reason: "wacc_not_above_growth" };
      const value = valueDcf(input.base, w, g);
      return { wacc: w, terminalGrowth: g, perShare: value.perShare, enterpriseValue: value.enterpriseValue, equityValue: value.equityValue, deltaFromBase: value.perShare - baseline.perShare, isBaseline: w === input.base.wacc && g === input.base.terminalGrowth, reason: null };
    }));
    return output("finance.sensitivity-analysis", input.base, { baselinePerShare: baseline.perShare, baselineWacc: input.base.wacc, baselineGrowth: input.base.terminalGrowth, currency: input.base.currency, monetaryUnit: input.base.monetaryUnit, convention: input.base.convention, invalidCells: rows.filter(r => r.perShare === null).length }, [{ id: "sensitivity", rows }], [...limitations, "DCF WACC/growth grid only; net debt is fixed per run, not a grid axis. No generic-model sensitivity or retained-run authorization within this pure kernel."], dcfBridgeChecks(input.base, baseline));
  },
};
