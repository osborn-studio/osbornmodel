/* DCF 模型的纯类型定义（从 components/DcfStudio.tsx 逐字提取，数值/结构不变）。 */

/* ════════════════════════ 后端 /dcf 返回结构 ════════════════════════ */
export interface VariantValue {
  ev: number;
  equity: number;
  perShare: number;
  pvExplicit: number;
  pvTerminal: number;
  terminalPctEv: number;
}
export interface Valuation {
  fcff: VariantValue;
  ebitda: VariantValue;
  adjusted: VariantValue;
  exSbc: VariantValue;
  rangePerShare: { min: number; median: number; max: number };
}
export interface RevenueLine { name: string; baseRevenue: number; cagr: number; note?: string }
export interface CostStructure {
  grossMarginPct: number; sgaPct: number; rdPct: number; sbcPct: number;
  daPct: number; capexPct: number; wcPctOfRev: number; taxRate: number; note?: string;
}
export interface Decomposition { revenueLines: RevenueLine[]; costStructure: CostStructure }
export interface Assumptions {
  wacc: number; terminalG: number; forecastYears: number; sharesDiluted: number;
  netDebt: number; exitEvEbitda: number; currencyUnit: string;
}
export interface ForecastRow {
  year: number; revenue: number; ebit: number; nopat: number; da: number;
  capex: number; dWc: number; sbc: number; ebitda: number;
  fcff: number; fcffAdj: number; fcfExSbc: number;
}
export interface Sensitivity {
  rowLabel: string; colLabel: string;
  rows: (number | string)[]; cols: (number | string)[]; grid: number[][];
}
export type FreshDataStatus = "fresh" | "empty" | "degraded";
export interface DcfFreshData {
  entity: string;
  asOf: string;
  query: string;
  attemptedAt: string;
  completedAt: string;
  provider: string;
  status: FreshDataStatus;
  degradationReason: "SEARCH_NOT_CONFIGURED" | "SEARCH_FAILED" | null;
  provenanceId: string;
  facts: Array<{
    field: string;
    value: string;
    source: { title: string; url: string; domain?: string; date?: string };
  }>;
}
export interface DcfResult {
  company: string; ticker?: string; currency?: string; asOf?: string;
  decomposition: Decomposition;
  assumptions: Assumptions;
  forecast: ForecastRow[];
  valuation: Valuation;
  sensitivity?: Sensitivity;
  narrative?: string;
  warnings?: string[];
  freshData?: DcfFreshData;
  html?: string;
}

/* 提交给 /dcf/recompute 的扁平假设结构。 */
export interface FlatAssumptions {
  revenueLines: { name: string; baseRevenue: number; cagr: number }[];
  grossMarginPct: number; sgaPct: number; rdPct: number; sbcPct: number;
  daPct: number; capexPct: number; wcPctOfRev: number; taxRate: number;
  wacc: number; terminalG: number; forecastYears: number;
  sharesDiluted: number; netDebt: number; exitEvEbitda: number;
  currency?: string; currencyUnit: string;
}

/* 编辑面板的扁平假设草稿（百分比以 ×100 展示，提交时 /100）。 */
export interface Draft {
  wacc: string; terminalG: string; forecastYears: string; taxRate: string;
  grossMarginPct: string; sgaPct: string; rdPct: string; sbcPct: string;
  daPct: string; capexPct: string; wcPctOfRev: string;
  sharesDiluted: string; netDebt: string; exitEvEbitda: string;
  lines: { name: string; baseRevenue: string; cagr: string }[];
}
