"use client";

import type { ValuationProfile, ValuationResult } from "@/lib/valuation-workbench/types";

const OUTPUT_LABELS: Record<string, string> = {
  cyclePerShare: "周期带 / 股", paradigmPerShare: "范式带 / 股", bandLow: "区间下限",
  bandHigh: "区间上限", bandMidpoint: "区间中点", currentPrice: "来源参考价",
  enterpriseValue: "企业价值", equityValue: "股权价值", perShare: "每股价值",
  pvExplicitFcff: "明确期 FCFF 现值", pvTerminal: "终值现值", terminalPctEv: "终值 / EV",
  sourceTargetLow: "来源目标下限", sourceTargetHigh: "来源目标上限", greaterChinaPctEv: "大中华区 / EV",
  wacc: "WACC", terminalGrowth: "永续增长 g", waccReference: "WACC 参考",
  cycleTerminalPctEv: "周期终值 / EV", paradigmTerminalPctEv: "范式终值 / EV",
};
const PERCENT_KEYS = new Set(["terminalPctEv", "cycleTerminalPctEv", "paradigmTerminalPctEv", "greaterChinaPctEv", "wacc", "terminalGrowth", "waccReference", "downsideAtLow", "downsideAtHigh"]);
const CHECK_LABELS: Record<string, string> = {
  sourceAnchorReproduced: "来源锚点复现", sourceMainForecastBalanceSheetPassed: "主预测资产负债表通过",
  sourceParadigmSimplifiedIdentityPassed: "范式简化等式通过", independentBands: "双带独立",
  sourceForecastBalanceSheetPassed: "来源预测资产负债表通过", sourceMethodIsFullFcffDcf: "来源为完整 FCFF DCF",
  bridgeReconciles: "估值桥勾稽", waccGreaterThanG: "WACC > g", sharesPositive: "股本为正",
};

function money(value: number, currency: string) {
  return new Intl.NumberFormat("zh-CN", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
}
function metric(key: string, value: number, currency: string) {
  if (PERCENT_KEYS.has(key)) return `${(value * 100).toFixed(1)}%`;
  if (/PerShare|band|Price|perShare|sourceTarget/i.test(key)) return money(value, currency);
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value);
}

export function ValuationResults({ profile, result, error }: { profile: ValuationProfile; result: ValuationResult | null; error: string }) {
  if (error) return <div role="alert" className="rounded-xl p-4 text-sm" style={{ color: "var(--negative)", background: "#fdecec", border: "1px solid #f3c4c4" }}>{error}</div>;
  if (!result) return <div className="grid min-h-[300px] place-items-center rounded-2xl bg-white p-8 text-center" style={{ border: "1px solid var(--border)", color: "var(--muted)" }}><div><p>载入默认假设后将显示估值桥、现金流与来源校验。</p><small className="mt-2 block">来源限制会随每次结果一并展示。</small></div></div>;

  const keys = profile === "cxmt-double-band"
    ? ["cyclePerShare", "paradigmPerShare", "bandMidpoint", "currentPrice", "cycleTerminalPctEv", "paradigmTerminalPctEv"]
    : profile === "generic-dcf"
      ? ["perShare", "enterpriseValue", "equityValue", "pvExplicitFcff", "pvTerminal", "terminalPctEv"]
      : ["perShare", "enterpriseValue", "equityValue", "sourceTargetLow", "sourceTargetHigh", "greaterChinaPctEv"];

  return (
    <section className="flex min-w-0 flex-col gap-4" aria-live="polite">
      <div className="rounded-2xl px-5 py-5 text-white" style={{ background: "var(--ink-deep)" }}>
        <p className="mb-2 text-[10px] font-semibold tracking-[.13em]" style={{ color: "var(--gold-bright)" }}>DETERMINISTIC OUTPUT</p>
        <h2 className="text-lg font-semibold">{result.method}</h2>
        <p className="mt-1 text-[12px]" style={{ color: "var(--panel-muted)" }}>{result.unit}</p>
        {profile === "cxmt-double-band" && <Band result={result} />}
      </div>

      <div className="grid grid-cols-2 overflow-hidden rounded-2xl bg-white md:grid-cols-3" style={{ border: "1px solid var(--border)" }}>
        {keys.map((key) => <div key={key} className="p-4" style={{ borderBottom: "1px solid var(--border-soft)", borderRight: "1px solid var(--border-soft)" }}><small className="block text-[10px] tracking-[.06em]" style={{ color: "var(--muted)" }}>{OUTPUT_LABELS[key] ?? key}</small><b className="num mt-1 block text-lg">{metric(key, result.outputs[key], result.currency)}</b></div>)}
      </div>

      <div className="rounded-2xl bg-white p-4" style={{ border: "1px solid var(--border)" }}>
        <h3 className="mb-3 text-sm font-semibold">{profile === "nike-china-sotp" ? "分部估值桥" : "预测序列"}</h3>
        <CashflowTable profile={profile} rows={result.cashflow} currency={result.currency} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-2xl bg-white p-4" style={{ border: "1px solid var(--border)" }}>
          <h3 className="mb-3 text-sm font-semibold">校验状态</h3>
          <div className="flex flex-wrap gap-2">{Object.entries(result.checks).map(([key, passed]) => <span key={key} className="rounded-full px-2.5 py-1 text-[11px] font-semibold" style={{ color: passed ? "var(--positive)" : "var(--negative)", background: passed ? "#eaf6ef" : "#fbeef0", border: `1px solid ${passed ? "#cfe7d9" : "#f0d4d8"}` }}>{passed ? "通过" : "未通过"} · {CHECK_LABELS[key] ?? key}</span>)}</div>
        </div>
        <div className="rounded-2xl p-4" style={{ color: "#6f560f", background: "#fff8e9", border: "1px solid #f0e3bd" }}>
          <h3 className="mb-2 text-sm font-semibold">来源限制</h3>
          <ul className="space-y-1.5 pl-4 text-[12px] leading-5">{result.warnings.map((warning) => <li key={warning} className="list-disc">{warning}</li>)}</ul>
        </div>
      </div>
    </section>
  );
}

function Band({ result }: { result: ValuationResult }) {
  const max = Math.max(result.outputs.currentPrice, result.outputs.bandHigh) * 1.08;
  const left = (result.outputs.bandLow / max) * 100;
  const width = ((result.outputs.bandHigh - result.outputs.bandLow) / max) * 100;
  const current = (result.outputs.currentPrice / max) * 100;
  return <div className="relative mt-6 h-12" aria-label={`双带区间 ${result.outputs.bandLow.toFixed(2)} 至 ${result.outputs.bandHigh.toFixed(2)} 元，参考价 ${result.outputs.currentPrice.toFixed(2)} 元`}><div className="absolute left-0 right-0 top-5 h-1 rounded-full" style={{ background: "rgba(255,255,255,.16)" }} /><div className="absolute top-4 h-3 rounded-full" style={{ left: `${left}%`, width: `${Math.max(width, 2)}%`, background: "var(--gold-bright)" }} /><span className="absolute top-0 -translate-x-1/2 text-[10px]" style={{ left: `${left}%` }}>周期 {result.outputs.bandLow.toFixed(2)}</span><span className="absolute top-0 -translate-x-1/2 text-[10px]" style={{ left: `${left + width}%` }}>范式 {result.outputs.bandHigh.toFixed(2)}</span><span className="absolute top-7 -translate-x-1/2 text-[10px]" style={{ left: `${current}%`, color: "#ffb1b7" }}>参考 {result.outputs.currentPrice.toFixed(2)}</span></div>;
}

function CashflowTable({ profile, rows, currency }: { profile: ValuationProfile; rows: Array<Record<string, number | string>>; currency: string }) {
  const columns = profile === "cxmt-double-band" ? [["year", "年度"], ["cycleFcff", "周期 FCFF"], ["paradigmRevenue", "范式收入"], ["paradigmFcff", "范式 FCFF"]] : profile === "generic-dcf" ? [["year", "年度"], ["revenue", "收入"], ["ebit", "EBIT"], ["fcff", "FCFF"]] : [["segment", "分部"], ["value", "EV"]];
  return <div className="overflow-x-auto thin-scroll"><table className="w-full border-collapse text-[11px]"><thead><tr>{columns.map(([key, label]) => <th key={key} className={key === "year" || key === "segment" ? "py-2 text-left" : "py-2 text-right"} style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>{label}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={i}>{columns.map(([key]) => <td key={key} className={key === "year" || key === "segment" ? "py-2 text-left" : "num py-2 text-right"} style={{ borderBottom: "1px solid var(--border-soft)" }}>{typeof row[key] === "number" && key !== "year" ? metric(key, row[key] as number, currency) : String(row[key])}</td>)}</tr>)}</tbody></table></div>;
}
