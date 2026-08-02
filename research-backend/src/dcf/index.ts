// 通用 DCF 系统的 §A 响应契约组装（前后端共用）。
// buildDcfResponse(company, assumptions, result) → 严格匹配 plan §A 的 JSON 对象（不含 html）。

import type { DcfAssumptions, DcfResult, VariantValuation } from "./engine";

export { computeComposite } from "./engine";
export type { DcfAssumptions, DcfResult, RevenueLine } from "./engine";
export { extractAssumptions, extractAssumptionsWithProvenance, coerceAssumptions } from "./extract";
export { assembleDcfReport } from "./report";

export interface DcfResponseVariant {
  ev: number;
  equity: number;
  perShare: number;
  pvExplicit: number;
  pvTerminal: number;
  terminalPctEv: number;
}

export interface DcfResponse {
  company: string;
  ticker: string;
  currency: string;
  asOf: string;
  decomposition: {
    revenueLines: Array<{ name: string; baseRevenue: number; cagr: number; note: string }>;
    costStructure: {
      grossMarginPct: number;
      sgaPct: number;
      rdPct: number;
      sbcPct: number;
      daPct: number;
      capexPct: number;
      wcPctOfRev: number;
      taxRate: number;
      note: string;
    };
  };
  assumptions: {
    wacc: number;
    terminalG: number;
    forecastYears: number;
    sharesDiluted: number;
    netDebt: number;
    exitEvEbitda: number;
    currencyUnit: string;
  };
  forecast: Array<{
    year: number;
    revenue: number;
    ebit: number;
    nopat: number;
    da: number;
    capex: number;
    dWc: number;
    sbc: number;
    ebitda: number;
    fcff: number;
    fcffAdj: number;
    fcfExSbc: number;
  }>;
  valuation: {
    fcff: DcfResponseVariant;
    ebitda: DcfResponseVariant;
    adjusted: DcfResponseVariant;
    exSbc: DcfResponseVariant;
    rangePerShare: { min: number; median: number; max: number };
  };
  sensitivity: {
    rowLabel: string;
    colLabel: string;
    rows: number[];
    cols: number[];
    grid: number[][];
  };
  narrative: string;
  warnings: string[];
}

function variant(v: VariantValuation): DcfResponseVariant {
  return {
    ev: v.ev,
    equity: v.equity,
    perShare: v.perShare,
    pvExplicit: v.pvExplicit,
    pvTerminal: v.pvTerminal,
    terminalPctEv: v.terminalPctEv,
  };
}

function buildNarrative(company: string, a: DcfAssumptions, result: DcfResult): string {
  const r = result.valuation.rangePerShare;
  const totalRev = a.revenueLines.reduce((s, l) => s + l.baseRevenue, 0);
  const top = a.revenueLines.slice().sort((x, y) => y.baseRevenue - x.baseRevenue)[0];
  const f = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "—");
  const p = (x: number) => `${(x * 100).toFixed(1)}%`;
  return [
    `## 收入解构`,
    `${company} 基年收入合计约 ${f(totalRev)} ${a.currencyUnit}，主要来源「${top?.name ?? "主营业务"}」，基年增速 ${p(top?.cagr ?? 0)}。`,
    ``,
    `## 成本解构`,
    `毛利率 ${p(a.grossMarginPct)}、SG&A ${p(a.sgaPct)}、R&D ${p(a.rdPct)}、SBC ${p(a.sbcPct)}、CapEx ${p(a.capexPct)}、税率 ${p(a.taxRate)}。`,
    ``,
    `## 估值结论`,
    `mid-year 折现（WACC ${p(a.wacc)}，g ${p(a.terminalG)}），4 现金流变体交叉验证。`,
    `- FCFF：每股 ${f(result.valuation.fcff.perShare)} ${a.currency}（终值占 EV ${p(result.valuation.fcff.terminalPctEv)}）`,
    `- 扣非：${f(result.valuation.adjusted.perShare)}；扣 SBC：${f(result.valuation.exSbc.perShare)}；EBITDA 退出倍数：${f(result.valuation.ebitda.perShare)}`,
    `- **每股价值区间 ${f(r.min)} ~ ${f(r.max)} ${a.currency}，中位 ${f(r.median)} ${a.currency}**`,
  ].join("\n");
}

/** 组装 §A 响应对象（不含 html，由路由追加）。 */
export function buildDcfResponse(company: string, a: DcfAssumptions, result: DcfResult): DcfResponse {
  const asOf = new Date().toISOString().slice(0, 7);
  return {
    company,
    ticker: "",
    currency: a.currency,
    asOf,
    decomposition: {
      revenueLines: a.revenueLines.map((l) => ({
        name: l.name,
        baseRevenue: l.baseRevenue,
        cagr: l.cagr,
        note: l.note ?? "",
      })),
      costStructure: {
        grossMarginPct: a.grossMarginPct,
        sgaPct: a.sgaPct,
        rdPct: a.rdPct,
        sbcPct: a.sbcPct,
        daPct: a.daPct,
        capexPct: a.capexPct,
        wcPctOfRev: a.wcPctOfRev,
        taxRate: a.taxRate,
        note: "",
      },
    },
    assumptions: {
      wacc: a.wacc,
      terminalG: a.terminalG,
      forecastYears: a.forecastYears,
      sharesDiluted: a.sharesDiluted,
      netDebt: a.netDebt,
      exitEvEbitda: a.exitEvEbitda,
      currencyUnit: a.currencyUnit,
    },
    forecast: result.forecast.map((r) => ({ ...r })),
    valuation: {
      fcff: variant(result.valuation.fcff),
      ebitda: variant(result.valuation.ebitda),
      adjusted: variant(result.valuation.adjusted),
      exSbc: variant(result.valuation.exSbc),
      rangePerShare: result.valuation.rangePerShare,
    },
    sensitivity: {
      rowLabel: result.sensitivity.rowLabel,
      colLabel: result.sensitivity.colLabel,
      rows: result.sensitivity.rows,
      cols: result.sensitivity.cols,
      grid: result.sensitivity.grid,
    },
    narrative: buildNarrative(company, a, result),
    warnings: [
      "AI 抽取的假设，关键数据请人工复核后再用于投资决策。",
      "终值采用 Gordon 永续增长（FCF 类）与 EV/EBITDA 退出倍数（EBITDA 变体）交叉验证，对 WACC−g 敏感。",
      "SBC 默认作为真实费用（含于 EBIT），另设扣 SBC 保守变体。",
    ],
  };
}
