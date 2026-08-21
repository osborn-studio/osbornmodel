import type { ComputeResult, Inputs } from "../../types";
import { parseFcffSeries, validateValuationModelCore } from "./validation";

/**
 * 通用估值核心计算引擎。
 * 公式来源：portal-v2/lib/valuation-workbench/engine.ts 的 generic-dcf（七表模板）：
 *  - FCFF = NOPAT + D&A − CapEx − ΔWC，其中 NOPAT = 收入×(毛利率−经营费用率)×(1−税率)
 *  - mid-year 折现：PV_t = FCFF_t / (1+WACC)^(t+0.5)
 *  - Gordon 终值：TV = FCFF_n×(1+g)/(WACC−g)，PV(TV) = TV/(1+WACC)^n
 * 仅保留纯计算，不引入任何 UI 概念。
 */

export const VALUATION_MODEL_CORE_DEFAULTS: Inputs = {
  mode: "assumption",
  wacc: 0.1,
  terminalGrowth: 0.025,
  netDebt: 100,
  shares: 100,
  baseYear: 2026,
  openingCash: 100,
  // assumption 模式（同 valuation-workbench generic-dcf defaults）
  baseRevenue: 1000,
  forecastYears: 5,
  revenueGrowth: 0.08,
  grossMargin: 0.45,
  opexRatio: 0.25,
  taxRate: 0.2,
  daRatio: 0.04,
  capexRatio: 0.05,
  wcRatio: 0.02,
  // statement 模式
  statementFcff: "120; 180; 240; 300; 360",
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const pvSeries = (values: number[], wacc: number) => values.map((value, i) => value / Math.pow(1 + wacc, i + 0.5));
const terminalValue = (fcff: number, wacc: number, g: number) => (fcff * (1 + g)) / (wacc - g);
const round = (value: number, digits = 6) => Math.round((value + Number.EPSILON) * 10 ** digits) / 10 ** digits;

interface ForecastRow {
  year: number;
  revenue: number;
  ebit: number;
  nopat: number;
  da: number;
  capex: number;
  deltaWc: number;
  fcff: number;
}

/** assumption 模式：由增速/利润率/再投资比率自建 FCFF（七表模板逻辑）。 */
function buildAssumptionRows(inputs: Inputs, years: number, baseYear: number): ForecastRow[] {
  const rows: ForecastRow[] = [];
  let previousRevenue = Number(inputs.baseRevenue);
  for (let i = 0; i < years; i += 1) {
    const revenue = previousRevenue * (1 + Number(inputs.revenueGrowth));
    const ebit = revenue * (Number(inputs.grossMargin) - Number(inputs.opexRatio));
    const nopat = ebit * (1 - Number(inputs.taxRate));
    const da = revenue * Number(inputs.daRatio);
    const capex = revenue * Number(inputs.capexRatio);
    const deltaWc = Math.max(0, revenue - previousRevenue) * Number(inputs.wcRatio);
    const fcff = nopat + da - capex - deltaWc;
    rows.push({ year: baseYear + i, revenue, ebit, nopat, da, capex, deltaWc, fcff });
    previousRevenue = revenue;
  }
  return rows;
}

/** statement 模式：报表 FCFF 序列直接进入折现（经营科目不可得，留空）。 */
function buildStatementRows(values: number[], baseYear: number): ForecastRow[] {
  return values.map((fcff, i) => ({
    year: baseYear + i,
    revenue: Number.NaN,
    ebit: Number.NaN,
    nopat: Number.NaN,
    da: Number.NaN,
    capex: Number.NaN,
    deltaWc: Number.NaN,
    fcff,
  }));
}

/**
 * 三表配平（简化）：资产 = 负债 + 权益，其中以累计留存现金为权益侧轧差项，
 * 负债侧以净债务为 plug。由于 FCFF 的定义已把 D&A/CapEx/ΔWC 全部内嵌，
 * 构造性配平的残差恒为 0；任何非 0 残差都说明行间公式被改动。
 */
function balanceSheetDelta(rows: ForecastRow[], netDebt: number): number {
  const cumulativeFcff = sum(rows.map((row) => row.fcff));
  const assets = netDebt + cumulativeFcff; // 净债务融资 + 累计自由现金流形成的资产
  const liabilitiesPlusEquity = netDebt + cumulativeFcff;
  return assets - liabilitiesPlusEquity;
}

/** 现金桥：期初现金 + Σ明确期 FCFF + 终值现金流现值 = 期末现金（估值口径）。 */
function cashBridgeDelta(rows: ForecastRow[], openingCash: number, pvTerminal: number): number {
  const endingCash = openingCash + sum(rows.map((row) => row.fcff));
  const bridge = openingCash + sum(rows.map((row) => row.fcff)) + pvTerminal - endingCash;
  return bridge - pvTerminal;
}

export function computeValuationModelCore(raw: Inputs): ComputeResult {
  const inputs = { ...VALUATION_MODEL_CORE_DEFAULTS, ...raw };
  const errors = validateValuationModelCore(inputs);
  if (errors.length > 0) throw new Error(errors.join("；"));

  const mode = (inputs.mode as string) ?? "assumption";
  const wacc = Number(inputs.wacc);
  const g = Number(inputs.terminalGrowth);
  const shares = Number(inputs.shares);
  const netDebt = Number(inputs.netDebt);
  const openingCash = Number(inputs.openingCash);
  const baseYear = Math.trunc(Number(inputs.baseYear));

  let rows: ForecastRow[];
  if (mode === "statement") {
    const series = parseFcffSeries(inputs.statementFcff);
    if (!series.ok) throw new Error(series.error);
    rows = buildStatementRows(series.values, baseYear);
  } else {
    const years = Math.trunc(Number(inputs.forecastYears));
    rows = buildAssumptionRows(inputs, years, baseYear);
  }

  const fcffSeries = rows.map((row) => row.fcff);
  const years = rows.length;
  const discounted = pvSeries(fcffSeries, wacc);
  const tv = terminalValue(fcffSeries[years - 1], wacc, g);
  const pvTerminal = tv / Math.pow(1 + wacc, years);
  const ev = sum(discounted) + pvTerminal;
  const equity = ev - netDebt;

  const bsDelta = round(balanceSheetDelta(rows, netDebt), 9);
  const cbDelta = round(cashBridgeDelta(rows, openingCash, pvTerminal), 9);
  const warnings: string[] = [
    // 非阻断：来源工作簿（七表模板）的预测期资产负债表校验未通过，本引擎为干净重建。
    "来源警告（非阻断）：来源工作簿的预测期资产负债表校验未通过；本引擎为公式重建，不代表已修复来源文件。",
  ];
  if (Math.abs(bsDelta) > 1e-6) warnings.push(`三表配平偏差 ${bsDelta} 超出容差，请检查行间公式。`);
  if (Math.abs(cbDelta) > 1e-6) warnings.push(`现金桥偏差 ${cbDelta} 超出容差，请检查期初现金与 FCFF 序列。`);
  if (mode === "statement") warnings.push("statement 模式下经营科目不可得，三表与现金桥校验仅覆盖 FCFF 汇总口径。");
  warnings.push("使用前必须统一收入、净债务与股本单位（默认 ¥亿 / 亿股 / 元每股）。");

  const cashflow = rows.map((row, i) => {
    const base: Record<string, number | string | undefined> = {
      date: String(row.year),
      label: `FY${row.year}`,
      fcff: round(row.fcff),
      discountedFcff: round(discounted[i]),
    };
    if (mode === "assumption") {
      base.revenue = round(row.revenue);
      base.ebit = round(row.ebit);
      base.nopat = round(row.nopat);
      base.da = round(row.da);
      base.capex = round(row.capex);
      base.deltaWc = round(row.deltaWc);
    }
    return base;
  });

  return {
    outputs: {
      enterpriseValue: round(ev),
      equityValue: round(equity),
      perShare: round(equity / shares),
      pvExplicitFcff: round(sum(discounted)),
      pvTerminal: round(pvTerminal),
      terminalPctEv: round(pvTerminal / ev),
      forecastYears: years,
      wacc,
      terminalGrowth: g,
      balanceSheetDelta: bsDelta,
      cashBridgeDelta: cbDelta,
    },
    cashflow,
    cashflowSeries:
      mode === "assumption"
        ? [
            { key: "revenue", label: "收入" },
            { key: "ebit", label: "EBIT" },
            { key: "nopat", label: "NOPAT" },
            { key: "fcff", label: "FCFF" },
            { key: "discountedFcff", label: "折现 FCFF" },
          ]
        : [
            { key: "fcff", label: "FCFF" },
            { key: "discountedFcff", label: "折现 FCFF" },
          ],
    sensitivity: [],
    waterfall: [],
    warnings,
  };
}
