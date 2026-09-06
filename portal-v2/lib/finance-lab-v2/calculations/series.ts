import { z } from "zod";
import { boundedNumber, contextShape, date, ensureAtCutoff, output, positiveNumber, sourceId, syntheticContext, text, timestamp, validateSources } from "./common";

const barSchema = z.object({ date, open: positiveNumber, high: positiveNumber, low: positiveNumber, close: positiveNumber, volume: z.number().finite().min(0).max(1e15), sourceId }).strict().refine(bar => bar.low <= Math.min(bar.open, bar.close) && bar.high >= Math.max(bar.open, bar.close), "Invalid OHLC range");
export const candlestickInputSchema = z.object({
  ...contextShape, symbol: text, currency: z.string().regex(/^[A-Z]{3}$/),
  interval: z.literal("1d"), timezone: text,
  adjustment: z.enum(["unadjusted", "split_adjusted", "total_return_adjusted"]),
  movingAveragePeriods: z.number().int().min(2).max(250),
  bars: z.array(barSchema).min(2).max(5000),
}).strict();
export type CandlestickInput = z.infer<typeof candlestickInputSchema>;
const candlestickSample: CandlestickInput = {
  ...syntheticContext, symbol: "SYNTH", currency: "USD", interval: "1d", timezone: "UTC", adjustment: "unadjusted", movingAveragePeriods: 2,
  bars: [
    { date: "2026-01-03", open: 110, high: 111, low: 98, close: 99, volume: 150, sourceId: "synthetic" },
    { date: "2026-01-01", open: 100, high: 101, low: 99, close: 100, volume: 100, sourceId: "synthetic" },
    { date: "2026-01-02", open: 100, high: 111, low: 99, close: 110, volume: 200, sourceId: "synthetic" },
  ],
};
export const candlestickAnalysis = {
  id: "equity.candlestick-analysis", version: "2.0.0", inputSchema: candlestickInputSchema, sample: candlestickSample,
  calculate(raw: unknown) {
    const input = candlestickInputSchema.parse(raw);
    validateSources(input, input.bars.map(b => b.sourceId));
    let cutoffMarketDate: string;
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: input.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(input.asOf));
      const part = (type: string) => parts.find(p => p.type === type)!.value;
      cutoffMarketDate = `${part("year")}-${part("month")}-${part("day")}`;
    } catch { throw new Error("invalid_timezone"); }
    const bars = [...input.bars].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    if (new Set(bars.map(b => b.date)).size !== bars.length) throw new Error("duplicate_bar_date");
    for (const bar of bars) if (bar.date >= cutoffMarketDate) throw new Error("after_cutoff: daily bars must be strictly before the market-local asOf date; same-day close availability is unknown");
    let peak = bars[0].close;
    let maxDrawdown = 0;
    const returns: number[] = [];
    const rows = bars.map((bar, index) => {
      const periodReturn = index ? bar.close / bars[index - 1].close - 1 : null;
      if (periodReturn !== null) returns.push(periodReturn);
      peak = Math.max(peak, bar.close);
      const drawdown = 1 - bar.close / peak;
      maxDrawdown = Math.max(maxDrawdown, drawdown);
      const movingAverage = index + 1 >= input.movingAveragePeriods ? bars.slice(index + 1 - input.movingAveragePeriods, index + 1).reduce((s, b) => s + b.close, 0) / input.movingAveragePeriods : null;
      return { ...bar, periodReturn, movingAverage, drawdown, intrabarRange: bar.high - bar.low, body: bar.close - bar.open, upperWick: bar.high - Math.max(bar.open, bar.close), lowerWick: Math.min(bar.open, bar.close) - bar.low };
    });
    const meanReturn = returns.reduce((s, r) => s + r, 0) / returns.length;
    const sampleVolatility = returns.length > 1 ? Math.sqrt(returns.reduce((s, r) => s + (r - meanReturn) ** 2, 0) / (returns.length - 1)) : null;
    return output("equity.candlestick-analysis", input, {
      symbol: input.symbol, currency: input.currency, interval: input.interval, timezone: input.timezone, adjustment: input.adjustment, cutoffMarketDate,
      firstDate: bars[0].date, lastDate: bars.at(-1)!.date, totalReturn: bars.at(-1)!.close / bars[0].close - 1,
      maxDrawdown, meanPeriodReturn: meanReturn, periodReturnSampleVolatility: sampleVolatility,
      meanVolume: bars.reduce((s, b) => s + b.volume, 0) / bars.length,
    }, [{ id: "ohlcv", rows }], [
      "Chronologically sorted supplied daily bars. Returns are close-to-close; sample volatility uses n-1 over available adjacent-bar returns and is not annualized. Missing trading sessions are not inferred.",
      "Drawdown is close-based, not intraday. Moving average uses supplied bars, not calendar days. No buy/sell signals or predictive pattern claims.",
      "Adjustment metadata is user-declared, not independently verified. Unadjusted returns may include split/dividend effects; all bars must use the same declared basis.",
      "Date-only daily bars must be strictly before the asOf calendar date in the supplied market timezone. Same-day bars are rejected because no close/publication timestamp is supplied; source availability is not independently verified.",
    ]);
  },
};

const ruleSchema = z.object({ id: sourceId, type: z.enum(["crosses_above", "crosses_below", "price_above", "price_below", "return_above", "return_below"]), threshold: boundedNumber }).strict().superRefine((rule, ctx) => {
  if (!rule.type.startsWith("return_") && rule.threshold <= 0) ctx.addIssue({ code: "custom", message: "Price thresholds must be positive" });
  if (rule.type.startsWith("return_") && (rule.threshold < -1 || rule.threshold > 100)) ctx.addIssue({ code: "custom", message: "Return thresholds use decimal rates between -1 and 100" });
});
export const stockMonitoringInputSchema = z.object({
  ...contextShape, symbol: text, currency: z.string().regex(/^[A-Z]{3}$/), adjustment: z.enum(["unadjusted", "split_adjusted", "total_return_adjusted"]),
  points: z.array(z.object({ at: timestamp, price: positiveNumber, sourceId }).strict()).min(1).max(1000),
  rules: z.array(ruleSchema).min(1).max(10),
}).strict();
export type StockMonitoringInput = z.infer<typeof stockMonitoringInputSchema>;
const stockMonitoringSample: StockMonitoringInput = {
  ...syntheticContext, symbol: "SYNTH", currency: "USD", adjustment: "unadjusted",
  points: [
    { at: "2026-01-01T16:00:00Z", price: 100, sourceId: "synthetic" },
    { at: "2026-01-02T16:00:00Z", price: 110, sourceId: "synthetic" },
    { at: "2026-01-03T16:00:00Z", price: 99, sourceId: "synthetic" },
  ], rules: [{ id: "up", type: "crosses_above", threshold: 105 }],
};
export const stockMonitoring = {
  id: "equity.stock-monitoring", version: "2.0.0", inputSchema: stockMonitoringInputSchema, sample: stockMonitoringSample,
  calculate(raw: unknown) {
    const input = stockMonitoringInputSchema.parse(raw);
    validateSources(input, input.points.map(p => p.sourceId));
    const points = [...input.points].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    if (new Set(points.map(p => Date.parse(p.at))).size !== points.length) throw new Error("duplicate_point_timestamp");
    if (new Set(input.rules.map(r => r.id)).size !== input.rules.length) throw new Error("duplicate_rule_id");
    points.forEach(p => ensureAtCutoff(p.at, input.asOf));
    const rows = points.flatMap((point, index) => input.rules.map(rule => {
      const previous = index ? points[index - 1] : null;
      const needsPrevious = rule.type.startsWith("crosses_") || rule.type.startsWith("return_");
      const value = rule.type.startsWith("return_") ? previous ? point.price / previous.price - 1 : null : point.price;
      let fired = false;
      switch (rule.type) {
        case "price_above": case "return_above": fired = value !== null && value > rule.threshold; break;
        case "price_below": case "return_below": fired = value !== null && value < rule.threshold; break;
        case "crosses_above": fired = previous !== null && previous.price <= rule.threshold && point.price > rule.threshold; break;
        case "crosses_below": fired = previous !== null && previous.price >= rule.threshold && point.price < rule.threshold; break;
      }
      return { ruleId: rule.id, type: rule.type, at: point.at, sourceId: point.sourceId, previousSourceId: previous?.sourceId ?? null, previousAt: previous?.at ?? null, previousPrice: previous?.price ?? null, price: point.price, value, threshold: rule.threshold, status: needsPrevious && !previous ? "insufficient_data" : fired ? "fired" : "not_fired" };
    }));
    return output("equity.stock-monitoring", input, { symbol: input.symbol, currency: input.currency, adjustment: input.adjustment, mode: "on_demand_simulation", firedEvents: rows.filter(r => r.status === "fired").length, insufficientDataEvents: rows.filter(r => r.status === "insufficient_data").length, notificationAction: "none", schedulingAction: "none", tradeAction: "none" }, [{ id: "simulation", rows }], [
      "On-demand rule simulation only; no monitor activation, persistence, delivery, scheduling or trading. Repeated identical runs return the same log and send nothing.",
      "Price variables only; no EPS/fundamental rules or cooldown. Unsupported rule fields are rejected, not interpreted as missing fundamental evidence.",
      "Crossing rules require a preceding supplied point; price-level rules may fire at multiple points. Comparisons are strict; equality is not a trigger. Adjacent-point returns use the supplied sequence, with no assumed sampling frequency.",
    ]);
  },
};
