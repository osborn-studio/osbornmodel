import type { ValuationInputs, ValuationProfile, ValuationProfileConfig } from "./types";

export const PROFILE_CONFIGS: Record<ValuationProfile, ValuationProfileConfig> = {
  "cxmt-double-band": {
    id: "cxmt-double-band",
    label: "长鑫 · 双带",
    eyebrow: "CXMT V7.4",
    description: "周期归一化 FCFF 与 AI/HBM 范式机制独立估值，默认复现来源锚点。",
    method: "周期带 DCF + 范式带 DCF",
    currency: "CNY",
    defaults: {
      wacc: 0.167512, terminalGrowth: 0.025, netDebt: 944.79, shares: 668.81,
      currentPrice: 52.95, minorityInterest: 0.5, cycleFcffScale: 1,
      paradigmRevenueScale: 1, paradigmMarginDelta: 0,
    },
    fields: [
      { key: "wacc", label: "WACC", type: "percent", min: 0.01, max: 0.5 },
      { key: "terminalGrowth", label: "永续增长 g", type: "percent", min: -0.1, max: 0.1 },
      { key: "cycleFcffScale", label: "周期 FCFF 系数", type: "number", unit: "×", min: 0.1, max: 3, step: 0.05 },
      { key: "paradigmRevenueScale", label: "范式收入系数", type: "number", unit: "×", min: 0.1, max: 3, step: 0.05 },
      { key: "paradigmMarginDelta", label: "范式 GM 调整", type: "percent", min: -0.3, max: 0.3 },
      { key: "minorityInterest", label: "少数股东比例", type: "percent", min: 0, max: 0.95 },
      { key: "netDebt", label: "净债务", type: "number", unit: "亿元" },
      { key: "shares", label: "总股本", type: "number", unit: "亿股", min: 0.01 },
      { key: "currentPrice", label: "参考股价", type: "number", unit: "元", min: 0.01 },
    ],
  },
  "generic-dcf": {
    id: "generic-dcf",
    label: "通用 · FCFF",
    eyebrow: "7-SHEET BASE",
    description: "由通用七表模板抽象出的轻量 FCFF 引擎，显式呈现经营、再投资与终值。",
    method: "Mid-year FCFF DCF",
    currency: "CNY",
    defaults: {
      baseRevenue: 1000, forecastYears: 5, revenueGrowth: 0.08, grossMargin: 0.45,
      opexRatio: 0.25, taxRate: 0.2, daRatio: 0.04, capexRatio: 0.05,
      wcRatio: 0.02, wacc: 0.1, terminalGrowth: 0.025, netDebt: 100, shares: 100,
    },
    fields: [
      { key: "baseRevenue", label: "基期收入", type: "number", unit: "亿元", min: 0 },
      { key: "forecastYears", label: "预测年数", type: "number", unit: "年", min: 3, max: 15, step: 1 },
      { key: "revenueGrowth", label: "收入增速", type: "percent", min: -0.9, max: 2 },
      { key: "grossMargin", label: "毛利率", type: "percent", min: 0, max: 1 },
      { key: "opexRatio", label: "经营费用率", type: "percent", min: 0, max: 1 },
      { key: "taxRate", label: "税率", type: "percent", min: 0, max: 0.6 },
      { key: "daRatio", label: "D&A / 收入", type: "percent", min: 0, max: 1 },
      { key: "capexRatio", label: "CapEx / 收入", type: "percent", min: 0, max: 1 },
      { key: "wcRatio", label: "ΔWC 系数", type: "percent", min: 0, max: 1 },
      { key: "wacc", label: "WACC", type: "percent", min: 0.01, max: 0.5 },
      { key: "terminalGrowth", label: "永续增长 g", type: "percent", min: -0.1, max: 0.1 },
      { key: "netDebt", label: "净债务", type: "number", unit: "亿元" },
      { key: "shares", label: "总股本", type: "number", unit: "亿股", min: 0.01 },
    ],
  },
  "nike-china-sotp": {
    id: "nike-china-sotp",
    label: "Nike China · SOTP",
    eyebrow: "CASE STUDY",
    description: "忠实复算文档披露的分部估值桥；不把缺失的现金流预测伪装成 DCF。",
    method: "Sum-of-the-parts",
    currency: "USD",
    defaults: {
      greaterChinaEv: 15, northAmericaEv: 55, emeaEv: 28, aplaEv: 18,
      netDebt: 3, shares: 1.45, wacc: 0.085, sourceTargetLow: 78, sourceTargetHigh: 85,
    },
    fields: [
      { key: "greaterChinaEv", label: "大中华区 EV", type: "number", unit: "$bn", min: 0 },
      { key: "northAmericaEv", label: "北美 EV", type: "number", unit: "$bn", min: 0 },
      { key: "emeaEv", label: "EMEA EV", type: "number", unit: "$bn", min: 0 },
      { key: "aplaEv", label: "APLA EV", type: "number", unit: "$bn", min: 0 },
      { key: "netDebt", label: "净债务", type: "number", unit: "$bn" },
      { key: "shares", label: "稀释股数", type: "number", unit: "bn", min: 0.01 },
      { key: "wacc", label: "WACC 参考", type: "percent", min: 0.01, max: 0.5 },
      { key: "sourceTargetLow", label: "来源目标下限", type: "number", unit: "$", min: 0 },
      { key: "sourceTargetHigh", label: "来源目标上限", type: "number", unit: "$", min: 0 },
    ],
  },
};

export const PROFILE_ORDER: ValuationProfile[] = ["cxmt-double-band", "generic-dcf", "nike-china-sotp"];

export function initialInputs(profile: ValuationProfile): ValuationInputs {
  return { ...PROFILE_CONFIGS[profile].defaults };
}
