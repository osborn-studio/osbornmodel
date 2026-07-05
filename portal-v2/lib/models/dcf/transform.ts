/* DCF 假设草稿 <-> 扁平假设 的双向转换（从 components/DcfStudio.tsx 逐字提取，数值/逻辑不变）。 */

import type { DcfResult, Draft, FlatAssumptions } from "./types";

export function buildDraft(r: DcfResult): Draft {
  const a = r.assumptions; const c = r.decomposition.costStructure;
  const p = (v: number) => (Number.isFinite(v) ? String(+(v * 100).toFixed(4)) : "0");
  const n = (v: number) => (Number.isFinite(v) ? String(v) : "0");
  return {
    wacc: p(a.wacc), terminalG: p(a.terminalG), forecastYears: n(a.forecastYears), taxRate: p(c.taxRate),
    grossMarginPct: p(c.grossMarginPct), sgaPct: p(c.sgaPct), rdPct: p(c.rdPct), sbcPct: p(c.sbcPct),
    daPct: p(c.daPct), capexPct: p(c.capexPct), wcPctOfRev: p(c.wcPctOfRev),
    sharesDiluted: n(a.sharesDiluted), netDebt: n(a.netDebt), exitEvEbitda: n(a.exitEvEbitda),
    lines: r.decomposition.revenueLines.map((l) => ({ name: l.name, baseRevenue: n(l.baseRevenue), cagr: p(l.cagr) })),
  };
}

export function draftToFlat(d: Draft, r: DcfResult): FlatAssumptions {
  const f = (s: string) => { const x = parseFloat(s); return Number.isFinite(x) ? x : 0; };
  const fp = (s: string) => f(s) / 100;
  return {
    revenueLines: d.lines.map((l) => ({ name: l.name.trim() || "未命名", baseRevenue: f(l.baseRevenue), cagr: fp(l.cagr) })),
    grossMarginPct: fp(d.grossMarginPct), sgaPct: fp(d.sgaPct), rdPct: fp(d.rdPct), sbcPct: fp(d.sbcPct),
    daPct: fp(d.daPct), capexPct: fp(d.capexPct), wcPctOfRev: fp(d.wcPctOfRev), taxRate: fp(d.taxRate),
    wacc: fp(d.wacc), terminalG: fp(d.terminalG), forecastYears: Math.max(1, Math.round(f(d.forecastYears))),
    sharesDiluted: f(d.sharesDiluted), netDebt: f(d.netDebt), exitEvEbitda: f(d.exitEvEbitda),
    currency: r.currency, currencyUnit: r.assumptions.currencyUnit,
  };
}
