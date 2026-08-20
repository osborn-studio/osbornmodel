import { initialInputs } from "./config";
import type { ValuationInputs, ValuationProfile, ValuationResult } from "./types";

const CYCLE_FCFF = [-348.222, 1211.197693926, 2637.11361186762, 3929.48751202347, 2999.70698083883, 1796.75268758602, 1420.50691141046, 2198.45769543685, 3310.08935507719, 4512.49007007994];
const PARADIGM_REVENUE = [2798.25768, 3956.856500986667, 5949.922288128001, 5637.181441052159, 6580.494356099999, 7594.790283755999, 9153.939664674872, 11234.48552963611, 13242.22985926409, 15495.31579277204];
const PARADIGM_GM = [0.7494512370997942, 0.7949281203911078, 0.8342707766171102, 0.8206763414357436, 0.8522907326713268, 0.8728138679397097, 0.8786194752530669, 0.8871480499346848, 0.8924531581813862, 0.8992847631586853];
const PARADIGM_DA = [320, 360, 400, 420, 430, 440, 450, 440, 420, 400];
const PARADIGM_CAPEX = [400, 300, 280, 300, 320, 350, 380, 350, 320, 320];
const PARADIGM_TAX = [0, 0, 0.05, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12, 0.12];

export const defaultInputs = initialInputs;

function n(inputs: ValuationInputs, key: string): number {
  const value = Number(inputs[key]);
  if (!Number.isFinite(value)) throw new Error(`${key} 必须是有限数值`);
  return value;
}

function validateDiscount(wacc: number, g: number) {
  if (!(wacc > g)) throw new Error("WACC 必须大于永续增长率 g");
  if (wacc <= 0 || wacc > 0.5) throw new Error("WACC 必须位于 (0, 50%]");
  if (g < -0.1 || g > 0.1) throw new Error("永续增长率必须位于 [-10%, 10%]");
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const pvSeries = (values: number[], wacc: number) => values.map((value, i) => value / Math.pow(1 + wacc, i + 0.5));
const terminalValue = (fcff: number, wacc: number, g: number) => (fcff * (1 + g)) / (wacc - g);
const round = (value: number, digits = 6) => Math.round((value + Number.EPSILON) * (10 ** digits)) / (10 ** digits);

function computeGeneric(inputs: ValuationInputs): ValuationResult {
  const years = Math.trunc(n(inputs, "forecastYears"));
  const wacc = n(inputs, "wacc");
  const g = n(inputs, "terminalGrowth");
  const shares = n(inputs, "shares");
  validateDiscount(wacc, g);
  if (years < 3 || years > 15) throw new Error("预测年数必须在 3–15 年");
  if (shares <= 0) throw new Error("总股本必须为正数");

  const rows: Array<Record<string, number>> = [];
  let previousRevenue = n(inputs, "baseRevenue");
  for (let i = 0; i < years; i += 1) {
    const revenue = previousRevenue * (1 + n(inputs, "revenueGrowth"));
    const ebit = revenue * (n(inputs, "grossMargin") - n(inputs, "opexRatio"));
    const nopat = ebit * (1 - n(inputs, "taxRate"));
    const da = revenue * n(inputs, "daRatio");
    const capex = revenue * n(inputs, "capexRatio");
    const deltaWc = Math.max(0, revenue - previousRevenue) * n(inputs, "wcRatio");
    const fcff = nopat + da - capex - deltaWc;
    rows.push({ year: 2027 + i, revenue, ebit, nopat, da, capex, deltaWc, fcff });
    previousRevenue = revenue;
  }
  const discounted = pvSeries(rows.map((row) => row.fcff), wacc);
  const pvTerminal = terminalValue(rows.at(-1)!.fcff, wacc, g) / Math.pow(1 + wacc, years);
  const ev = sum(discounted) + pvTerminal;
  const equity = ev - n(inputs, "netDebt");
  return {
    profile: "generic-dcf", method: "Mid-year FCFF DCF · Gordon 终值", currency: "CNY", unit: "亿元 / 亿股 / 元每股",
    outputs: { enterpriseValue: round(ev), equityValue: round(equity), perShare: round(equity / shares), pvExplicitFcff: round(sum(discounted)), pvTerminal: round(pvTerminal), terminalPctEv: round(pvTerminal / ev), wacc, terminalGrowth: g },
    cashflow: rows.map((row, i) => ({ ...Object.fromEntries(Object.entries(row).map(([key, value]) => [key, round(value)])), discountedFcff: round(discounted[i]) })),
    checks: { waccGreaterThanG: true, sharesPositive: true, sourceForecastBalanceSheetPassed: false },
    warnings: ["这是对七表模板的干净重建，不代表已修复来源工作簿未通过的预测期资产负债表校验。", "使用前必须统一收入、净债务与股本单位。"],
  };
}

function computeCxmt(inputs: ValuationInputs): ValuationResult {
  const wacc = n(inputs, "wacc");
  const g = n(inputs, "terminalGrowth");
  const shares = n(inputs, "shares");
  const netDebt = n(inputs, "netDebt");
  const minority = n(inputs, "minorityInterest");
  validateDiscount(wacc, g);
  if (shares <= 0) throw new Error("总股本必须为正数");
  if (minority < 0 || minority >= 1) throw new Error("少数股东比例必须位于 [0, 100%)");

  const cycleScale = n(inputs, "cycleFcffScale");
  const cycleFcff = CYCLE_FCFF.map((value) => value * cycleScale);
  const cyclePv = pvSeries(cycleFcff, wacc);
  const cyclePvTerminal = terminalValue(2273.66463853848 * cycleScale, wacc, g) / Math.pow(1 + wacc, 10);
  const cycleEv = sum(cyclePv) + cyclePvTerminal;
  const cyclePerShare = (cycleEv - netDebt) / shares;

  const revenueScale = n(inputs, "paradigmRevenueScale");
  const marginDelta = n(inputs, "paradigmMarginDelta");
  const revenue = PARADIGM_REVENUE.map((value) => value * revenueScale);
  const margins = PARADIGM_GM.map((value) => Math.min(0.95, Math.max(0, value + marginDelta)));
  const netIncome = revenue.map((value, i) => value * margins[i] * (1 - 0.19) * (1 - PARADIGM_TAX[i]));
  const paradigmFcff = netIncome.map((value, i) => value + PARADIGM_DA[i] - PARADIGM_CAPEX[i] - revenue[i] * 0.039);
  const paradigmPv = pvSeries(paradigmFcff, wacc);
  const terminalAdjustment = revenue.at(-1)! * (0.85 - margins.at(-1)!) * (1 - PARADIGM_TAX.at(-1)!);
  const paradigmPvTerminal = terminalValue(paradigmFcff.at(-1)! + terminalAdjustment, wacc, g) / Math.pow(1 + wacc, 10);
  const paradigmEv = sum(paradigmPv) + paradigmPvTerminal;
  const paradigmPerShare = ((paradigmEv - netDebt) * (1 - minority)) / shares;
  const low = Math.min(cyclePerShare, paradigmPerShare);
  const high = Math.max(cyclePerShare, paradigmPerShare);
  const currentPrice = n(inputs, "currentPrice");
  return {
    profile: "cxmt-double-band", method: "周期归一化 FCFF DCF + 范式机制 DCF", currency: "CNY", unit: "亿元 / 亿股 / 元每股",
    outputs: { cyclePerShare: round(cyclePerShare), paradigmPerShare: round(paradigmPerShare), bandLow: round(low), bandHigh: round(high), bandMidpoint: round((low + high) / 2), currentPrice, downsideAtLow: round(low / currentPrice - 1), downsideAtHigh: round(high / currentPrice - 1), cycleEnterpriseValue: round(cycleEv), paradigmEnterpriseValue: round(paradigmEv), cycleTerminalPctEv: round(cyclePvTerminal / cycleEv), paradigmTerminalPctEv: round(paradigmPvTerminal / paradigmEv), wacc, terminalGrowth: g },
    cashflow: cycleFcff.map((fcff, i) => ({ year: 2026 + i, cycleFcff: round(fcff), cycleDiscountedFcff: round(cyclePv[i]), paradigmRevenue: round(revenue[i]), paradigmNetIncome: round(netIncome[i]), paradigmFcff: round(paradigmFcff[i]), paradigmDiscountedFcff: round(paradigmPv[i]) })),
    checks: { waccGreaterThanG: true, sharesPositive: true, independentBands: true, sourceMainForecastBalanceSheetPassed: false, sourceParadigmSimplifiedIdentityPassed: true, sourceAnchorReproduced: Math.abs(cyclePerShare - 18.8925200630516) < 1e-6 && Math.abs(paradigmPerShare - 24.2112032700109) < 1e-6 },
    warnings: ["来源工作簿 FY2026E–FY2035E 主资产负债表校验未通过；范式页仅通过构造性的简化等式。", "范式状态仍为 INITIAL；来源确认条件为 2027 ASP 跌幅 <30% 且长协占比 >50%。", "来源 WACC 16.7512% 超出其自设 10%–13% 合理性检查，已保留该例外。"],
  };
}

function computeNike(inputs: ValuationInputs): ValuationResult {
  const values = ["greaterChinaEv", "northAmericaEv", "emeaEv", "aplaEv"].map((key) => n(inputs, key));
  const ev = sum(values);
  const shares = n(inputs, "shares");
  if (shares <= 0) throw new Error("稀释股数必须为正数");
  const equity = ev - n(inputs, "netDebt");
  return {
    profile: "nike-china-sotp", method: "SOTP · 文档虽以 DCF 命名，但披露的可复算桥为分部加总", currency: "USD", unit: "$bn / bn shares / $ per share",
    outputs: { enterpriseValue: round(ev), equityValue: round(equity), perShare: round(equity / shares), sourceTargetLow: n(inputs, "sourceTargetLow"), sourceTargetHigh: n(inputs, "sourceTargetHigh"), greaterChinaPctEv: round(values[0] / ev), waccReference: n(inputs, "wacc") },
    cashflow: [{ segment: "Greater China", value: values[0] }, { segment: "North America", value: values[1] }, { segment: "EMEA", value: values[2] }, { segment: "APLA", value: values[3] }],
    checks: { sharesPositive: true, bridgeReconciles: Math.abs(ev - 116) < 1e-9, sourceMethodIsFullFcffDcf: false },
    warnings: ["这是 SOTP，不是完整 FCFF DCF；来源未披露可复现的预测现金流序列。", "来源存在时间引用不一致及尚未逐项验证的市场事实，当前使用前应回到一手资料刷新。", "目标区间是历史案例假设，不是实时行情或投资建议。"],
  };
}

export function computeValuation(profile: ValuationProfile, overrides: ValuationInputs): ValuationResult {
  const inputs = { ...initialInputs(profile), ...overrides };
  if (profile === "cxmt-double-band") return computeCxmt(inputs);
  if (profile === "generic-dcf") return computeGeneric(inputs);
  return computeNike(inputs);
}
