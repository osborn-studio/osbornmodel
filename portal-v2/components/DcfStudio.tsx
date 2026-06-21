"use client";

import { useEffect, useRef, useState } from "react";

/* ────────────────────────── 后端 /dcf 返回结构 ────────────────────────── */
interface VariantValue {
  ev: number;
  equity: number;
  perShare: number;
  pvExplicit: number;
  pvTerminal: number;
  terminalPctEv: number;
}
interface Valuation {
  fcff: VariantValue;
  ebitda: VariantValue;
  adjusted: VariantValue;
  exSbc: VariantValue;
  rangePerShare: { min: number; median: number; max: number };
}
interface RevenueLine { name: string; baseRevenue: number; cagr: number; note?: string }
interface CostStructure {
  grossMarginPct: number; sgaPct: number; rdPct: number; sbcPct: number;
  daPct: number; capexPct: number; wcPctOfRev: number; taxRate: number; note?: string;
}
interface Decomposition { revenueLines: RevenueLine[]; costStructure: CostStructure }
interface Assumptions {
  wacc: number; terminalG: number; forecastYears: number; sharesDiluted: number;
  netDebt: number; exitEvEbitda: number; currencyUnit: string;
}
interface ForecastRow {
  year: number; revenue: number; ebit: number; nopat: number; da: number;
  capex: number; dWc: number; sbc: number; ebitda: number;
  fcff: number; fcffAdj: number; fcfExSbc: number;
}
interface Sensitivity {
  rowLabel: string; colLabel: string;
  rows: (number | string)[]; cols: (number | string)[]; grid: number[][];
}
interface DcfResult {
  company: string; ticker?: string; currency?: string; asOf?: string;
  decomposition: Decomposition;
  assumptions: Assumptions;
  forecast: ForecastRow[];
  valuation: Valuation;
  sensitivity?: Sensitivity;
  narrative?: string;
  warnings?: string[];
  html?: string;
}

const STORAGE_KEY = "rf_dcf_last";
const REQUEST_TIMEOUT_MS = 120_000;

/* ────────────────────────── 数字格式化 ────────────────────────── */
function num(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function pct(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  // 后端 pct 字段约定为 0-1 小数（如 0.42），统一 ×100 展示
  return `${(v * 100).toFixed(digits)}%`;
}
function axis(v: number | string): string {
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "—";
  // 敏感性轴常为比率（WACC / g）：<=1 视作百分比
  return Math.abs(v) <= 1 ? `${(v * 100).toFixed(1)}%` : num(v, 2);
}

/* 敏感性热力图配色（复用门户 Charts.tsx 算法）。 */
function lerp(a: number, b: number, t: number) { return Math.round(a + (b - a) * t); }
function heatColor(t: number): { bg: string; light: boolean } {
  if (t < 0.5) {
    const k = t / 0.5;
    return { bg: `rgb(${lerp(246, 234, k)},${lerp(211, 242, k)},${lerp(203, 251, k)})`, light: false };
  }
  const k = (t - 0.5) / 0.5;
  return { bg: `rgb(${lerp(220, 46, k)},${lerp(235, 117, k)},${lerp(249, 182, k)})`, light: k > 0.45 };
}

export default function DcfStudio() {
  const [company, setCompany] = useState("");
  const [result, setResult] = useState<DcfResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const frame = useRef<HTMLIFrameElement | null>(null);

  // 恢复上次结果
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setResult(JSON.parse(raw) as DcfResult);
    } catch { /* 损坏数据忽略 */ }
  }, []);

  function persist(r: DcfResult | null) {
    setResult(r);
    try {
      if (r) localStorage.setItem(STORAGE_KEY, JSON.stringify(r));
      else localStorage.removeItem(STORAGE_KEY);
    } catch { /* 隐私模式等忽略 */ }
  }

  async function generate() {
    const name = company.trim();
    if (!name) return;
    setError("");
    setBusy(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch("/api/dcf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company: name }),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "生成失败，请稍后重试");
        return;
      }
      persist((await res.json()) as DcfResult);
    } catch (e) {
      setError((e as Error)?.name === "AbortError" ? "请求超时（建模通常需 30-60 秒），请稍后重试" : "网络错误，请稍后重试");
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  const unit = result?.assumptions?.currencyUnit ?? "";
  const money = (v: number | undefined, digits = 2) => (v == null || !Number.isFinite(v) ? "—" : `${num(v, digits)}${unit}`);

  const input = {
    width: "100%", padding: "10px 13px", borderRadius: 10, fontSize: 14,
    border: "1px solid var(--border)", background: "var(--surface)",
  } as const;
  const btn = (primary: boolean, disabled: boolean) => ({
    padding: "10px 22px", borderRadius: 10, border: "none", cursor: disabled ? "not-allowed" : "pointer",
    background: primary ? "var(--navy)" : "var(--surface)", color: primary ? "#fff" : "var(--ink)",
    boxShadow: primary ? "none" : "inset 0 0 0 1px var(--border)", opacity: disabled ? 0.55 : 1,
    fontWeight: 600, fontSize: 14,
  } as const);
  const card = {
    background: "var(--surface)", border: "1px solid var(--border)",
    boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)",
  } as const;
  const sectionTitle = { fontSize: 12, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--blue)", fontWeight: 600, marginBottom: 14 } as const;
  const th = { fontWeight: 500, color: "var(--soft)", fontSize: 11, textAlign: "left", padding: "8px 10px", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" } as const;
  const td = { fontSize: 13, padding: "8px 10px", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" } as const;

  return (
    <div style={{ marginTop: 28 }}>
      {/* 输入区 */}
      <div className="rounded-[18px] p-6" style={card}>
        <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>公司名 *</label>
        <div className="flex gap-3">
          <input style={input} value={company} onChange={(e) => setCompany(e.target.value)}
            placeholder="如：宁德时代 / Apple / 比亚迪…"
            onKeyDown={(e) => { if (e.key === "Enter") void generate(); }} />
          <button type="button" style={btn(true, busy || !company.trim())} disabled={busy || !company.trim()} onClick={() => void generate()}>
            {busy ? "建模中…" : "生成估值"}
          </button>
          {result && !busy && (
            <button type="button" style={{ ...btn(false, false), color: "#a13030" }} onClick={() => persist(null)}>清空</button>
          )}
        </div>
        {busy && <p style={{ color: "var(--muted)", fontSize: 13, marginTop: 12 }}>研究与建模中…（约 30-60 秒）</p>}
        {error && <p style={{ color: "#a13030", fontSize: 13, marginTop: 10 }}>{error}</p>}
      </div>

      {result && (
        <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 18 }}>
          {/* 警告条 */}
          {result.warnings && result.warnings.length > 0 && (
            <div className="rounded-[14px]" style={{ background: "#fff7e6", border: "1px solid #f0dcae", padding: "12px 16px" }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "#8a6a14", marginBottom: 6 }}>提示</div>
              <ul style={{ margin: 0, paddingLeft: 18, color: "#7a5a17", fontSize: 13, lineHeight: 1.6 }}>
                {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}

          {/* 大卡：每股价值区间 */}
          <div className="rounded-[18px] p-6" style={card}>
            <div className="flex items-baseline justify-between flex-wrap gap-3">
              <div className="font-semibold tracking-tight" style={{ fontSize: 20 }}>
                {result.company}
                {result.ticker && <span className="num" style={{ fontSize: 13, color: "var(--muted)", marginLeft: 10 }}>{result.ticker}</span>}
              </div>
              {result.asOf && <span style={{ fontSize: 12, color: "var(--muted)" }}>截至 {result.asOf}</span>}
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 16, letterSpacing: ".06em", textTransform: "uppercase" }}>每股价值区间</div>
            <div className="num" style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 8 }}>
              <span style={{ fontSize: 22, color: "var(--muted)" }}>{unit}{num(result.valuation.rangePerShare.min)}</span>
              <span style={{ fontSize: 40, fontWeight: 700, color: "var(--positive)" }}>{unit}{num(result.valuation.rangePerShare.median)}</span>
              <span style={{ fontSize: 22, color: "var(--muted)" }}>{unit}{num(result.valuation.rangePerShare.max)}</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--soft)", marginTop: 6 }}>最低 · 中位（高亮） · 最高 · 币种单位 {unit || "—"}</div>
          </div>

          {/* 4 变体对比表 */}
          <div className="rounded-[18px] p-6" style={card}>
            <div style={sectionTitle}>四变体估值对比</div>
            <div className="overflow-x-auto thin-scroll">
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={th}>方法</th>
                    <th style={{ ...th, textAlign: "right" }}>每股价值</th>
                    <th style={{ ...th, textAlign: "right" }}>企业价值 EV</th>
                    <th style={{ ...th, textAlign: "right" }}>终值占比</th>
                  </tr>
                </thead>
                <tbody>
                  {([
                    ["FCFF 标准", result.valuation.fcff],
                    ["EBITDA 法", result.valuation.ebitda],
                    ["扣非 FCF", result.valuation.adjusted],
                    ["扣 SBC FCF", result.valuation.exSbc],
                  ] as [string, VariantValue][]).map(([label, v]) => (
                    <tr key={label}>
                      <td style={{ ...td, fontWeight: 600 }}>{label}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{money(v?.perShare)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{money(v?.ev)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{pct(v?.terminalPctEv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 收入结构解构 */}
          <div className="rounded-[18px] p-6" style={card}>
            <div style={sectionTitle}>收入结构解构</div>
            <div className="overflow-x-auto thin-scroll">
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={th}>分部</th>
                    <th style={{ ...th, textAlign: "right" }}>基期收入</th>
                    <th style={{ ...th, textAlign: "right" }}>CAGR</th>
                    <th style={th}>备注</th>
                  </tr>
                </thead>
                <tbody>
                  {result.decomposition.revenueLines.map((r, i) => (
                    <tr key={i}>
                      <td style={{ ...td, fontWeight: 600 }}>{r.name}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{money(r.baseRevenue)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{pct(r.cagr)}</td>
                      <td style={{ ...td, whiteSpace: "normal", color: "var(--muted)", fontSize: 12 }}>{r.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 成本结构卡 */}
          <div className="rounded-[18px] p-6" style={card}>
            <div style={sectionTitle}>成本结构</div>
            <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(130px,1fr))" }}>
              {([
                ["毛利率", result.decomposition.costStructure.grossMarginPct],
                ["销管费用 SG&A", result.decomposition.costStructure.sgaPct],
                ["研发 R&D", result.decomposition.costStructure.rdPct],
                ["股权激励 SBC", result.decomposition.costStructure.sbcPct],
                ["折旧摊销 D&A", result.decomposition.costStructure.daPct],
                ["资本开支 Capex", result.decomposition.costStructure.capexPct],
                ["营运资本 / 收入", result.decomposition.costStructure.wcPctOfRev],
                ["税率", result.decomposition.costStructure.taxRate],
              ] as [string, number][]).map(([label, v]) => (
                <div key={label}>
                  <small className="block mb-1" style={{ fontSize: 10.5, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--muted)" }}>{label}</small>
                  <b className="num" style={{ fontSize: 18, fontWeight: 600 }}>{pct(v)}</b>
                </div>
              ))}
            </div>
            {result.decomposition.costStructure.note && (
              <p style={{ marginTop: 14, paddingTop: 12, borderTop: "1px dashed var(--border)", color: "var(--muted)", fontSize: 12, lineHeight: 1.6 }}>
                {result.decomposition.costStructure.note}
              </p>
            )}
          </div>

          {/* 预测表 */}
          <div className="rounded-[18px] p-6" style={card}>
            <div style={sectionTitle}>财务预测</div>
            <div className="overflow-x-auto thin-scroll">
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {["年份", "营收", "EBIT", "NOPAT", "D&A", "Capex", "ΔWC", "SBC", "EBITDA", "FCFF", "FCFF(扣非)", "FCF(扣SBC)"].map((h, i) => (
                      <th key={h} style={{ ...th, textAlign: i === 0 ? "left" : "right" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.forecast.map((f) => (
                    <tr key={f.year}>
                      <td className="num" style={{ ...td, fontWeight: 600 }}>{f.year}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.revenue)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.ebit)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.nopat)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.da)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.capex)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.dWc)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.sbc)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.ebitda)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.fcff)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.fcffAdj)}</td>
                      <td className="num" style={{ ...td, textAlign: "right" }}>{num(f.fcfExSbc)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: 11, color: "var(--soft)", marginTop: 10 }}>
              单位 {unit || "—"} · WACC {pct(result.assumptions.wacc)} · 永续增长 g {pct(result.assumptions.terminalG)} · 预测 {result.assumptions.forecastYears} 年 · 稀释股本 {num(result.assumptions.sharesDiluted)} · 净负债 {num(result.assumptions.netDebt)} · 退出 EV/EBITDA {num(result.assumptions.exitEvEbitda)}×
            </div>
          </div>

          {/* 敏感性热力图 */}
          {result.sensitivity && result.sensitivity.grid.length > 0 && (
            <div className="rounded-[18px] p-6" style={card}>
              <div style={sectionTitle}>敏感性（{result.sensitivity.rowLabel} × {result.sensitivity.colLabel}）</div>
              <SensitivityHeatmap s={result.sensitivity} unit={unit} />
            </div>
          )}

          {/* 叙述 */}
          {result.narrative && (
            <div className="rounded-[18px] p-6" style={card}>
              <div style={sectionTitle}>估值叙述</div>
              <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "inherit", fontSize: 14, lineHeight: 1.7, color: "var(--ink)", margin: 0 }}>
                {result.narrative}
              </pre>
            </div>
          )}

          {/* 完整报告 / 打印 */}
          {result.html && (
            <div className="rounded-[18px] p-6" style={card}>
              <div className="flex items-center justify-between flex-wrap gap-3" style={{ marginBottom: 14 }}>
                <div style={{ ...sectionTitle, marginBottom: 0 }}>完整报告</div>
                <button type="button" onClick={() => frame.current?.contentWindow?.print()} className="font-semibold"
                  style={{ padding: "9px 20px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", fontSize: 14 }}>
                  打印 / 另存 PDF
                </button>
              </div>
              {/* sandbox 禁脚本：报告为纯静态 HTML；保留 allow-same-origin 以便父页调用 print()，allow-modals 供打印对话框。 */}
              <iframe ref={frame} srcDoc={result.html} title="DCF 估值报告" sandbox="allow-same-origin allow-modals"
                style={{ width: "100%", height: "78vh", border: "1px solid var(--border)", borderRadius: 14, background: "#fff" }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* 敏感性热力图：DCF 网格（rows[] × cols[] → grid[][]，单元为每股价值）。 */
function SensitivityHeatmap({ s, unit }: { s: Sensitivity; unit: string }) {
  const flat = s.grid.flat().filter(Number.isFinite);
  const min = flat.length ? Math.min(...flat) : 0;
  const max = flat.length ? Math.max(...flat) : 1;
  const range = max - min || 1;
  return (
    <div className="overflow-x-auto thin-scroll">
      <table style={{ borderCollapse: "separate", borderSpacing: 3, width: "100%", fontSize: 11.5 }}>
        <thead>
          <tr>
            <th style={{ fontWeight: 500, color: "var(--soft)", fontSize: 10.5, padding: 3 }} />
            {s.cols.map((c, j) => (
              <th key={j} style={{ fontWeight: 500, color: "var(--soft)", fontSize: 10.5, padding: 3, textAlign: "center" }}>{axis(c)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {s.rows.map((rowVal, i) => (
            <tr key={i}>
              <td className="num" style={{ color: "#3a4860", fontWeight: 500, textAlign: "right", paddingRight: 6, whiteSpace: "nowrap" }}>{axis(rowVal)}</td>
              {(s.grid[i] ?? []).map((v, j) => {
                const { bg, light } = heatColor((v - min) / range);
                return (
                  <td key={j} className="num" style={{ background: bg, color: light ? "#fff" : "#0f2a44", textAlign: "center", borderRadius: 6, padding: "7px 6px", fontWeight: 500, whiteSpace: "nowrap" }}>
                    {unit}{num(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-2 mt-2" style={{ fontSize: 10.5, color: "var(--soft)" }}>
        <span>低</span>
        <span style={{ height: 7, width: 120, borderRadius: 4, background: "linear-gradient(90deg,#fbe0da,#dcebf9,#9cc6ea,#2e75b6)" }} />
        <span>高</span>
        <span style={{ marginLeft: "auto" }}>每股价值 · {s.rowLabel} × {s.colLabel} · 单位 {unit || "—"}</span>
      </div>
    </div>
  );
}
