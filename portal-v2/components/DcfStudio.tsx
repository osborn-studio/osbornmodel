"use client";

import { useEffect, useRef, useState } from "react";

/* ════════════════════════ 后端 /dcf 返回结构 ════════════════════════ */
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

/* 提交给 /dcf/recompute 的扁平假设结构。 */
interface FlatAssumptions {
  revenueLines: { name: string; baseRevenue: number; cagr: number }[];
  grossMarginPct: number; sgaPct: number; rdPct: number; sbcPct: number;
  daPct: number; capexPct: number; wcPctOfRev: number; taxRate: number;
  wacc: number; terminalG: number; forecastYears: number;
  sharesDiluted: number; netDebt: number; exitEvEbitda: number;
  currency?: string; currencyUnit: string;
}

const STORAGE_KEY = "rf_dcf_last";
const REQUEST_TIMEOUT_MS = 120_000;
const RECOMPUTE_TIMEOUT_MS = 45_000;

/* ════════════════════════ 数字格式化 ════════════════════════ */
function num(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function pct(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}
function axis(v: number | string): string {
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "—";
  return Math.abs(v) <= 1 ? `${(v * 100).toFixed(1)}%` : num(v, 2);
}

/* 敏感性热力图配色（复用门户 Charts.tsx 算法：0 淡红→0.5 浅蓝→1 主蓝）。 */
function lerp(a: number, b: number, t: number) { return Math.round(a + (b - a) * t); }
function heatColor(t: number): { bg: string; light: boolean } {
  if (t < 0.5) {
    const k = t / 0.5;
    return { bg: `rgb(${lerp(246, 234, k)},${lerp(211, 242, k)},${lerp(203, 251, k)})`, light: false };
  }
  const k = (t - 0.5) / 0.5;
  return { bg: `rgb(${lerp(220, 46, k)},${lerp(235, 117, k)},${lerp(46, 117, k)})`, light: k > 0.4 };
}

/* 编辑面板的扁平假设草稿（百分比以 ×100 展示，提交时 /100）。 */
interface Draft {
  wacc: string; terminalG: string; forecastYears: string; taxRate: string;
  grossMarginPct: string; sgaPct: string; rdPct: string; sbcPct: string;
  daPct: string; capexPct: string; wcPctOfRev: string;
  sharesDiluted: string; netDebt: string; exitEvEbitda: string;
  lines: { name: string; baseRevenue: string; cagr: string }[];
}

function buildDraft(r: DcfResult): Draft {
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

function draftToFlat(d: Draft, r: DcfResult): FlatAssumptions {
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

/* ════════════════════════ 主组件 ════════════════════════ */
export default function DcfStudio() {
  const [company, setCompany] = useState("");
  const [result, setResult] = useState<DcfResult | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);             // 首次 LLM 建模
  const [recomputing, setRecomputing] = useState(false); // 确定性重算
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const frame = useRef<HTMLIFrameElement | null>(null);

  // 恢复上次结果
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const r = JSON.parse(raw) as DcfResult;
        setResult(r);
        setDraft(buildDraft(r));
      }
    } catch { /* 损坏数据忽略 */ }
  }, []);

  function persist(r: DcfResult | null, resetDraft = true) {
    setResult(r);
    if (r && resetDraft) setDraft(buildDraft(r));
    if (!r) setDraft(null);
    setDirty(false);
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
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company: name }), signal: ctrl.signal,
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

  async function recompute() {
    if (!result || !draft) return;
    setError("");
    setRecomputing(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), RECOMPUTE_TIMEOUT_MS);
    try {
      const res = await fetch("/api/dcf/recompute", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company: result.company, assumptions: draftToFlat(draft, result) }),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "重算失败，请检查假设后重试");
        return;
      }
      // 重算保留当前编辑草稿（不覆盖用户输入），仅更新计算结果。
      persist((await res.json()) as DcfResult, false);
    } catch (e) {
      setError((e as Error)?.name === "AbortError" ? "重算超时，请稍后重试" : "网络错误，请稍后重试");
    } finally {
      clearTimeout(timer);
      setRecomputing(false);
    }
  }

  function setLine(i: number, patch: Partial<Draft["lines"][number]>) {
    setDraft((d) => d && ({ ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
    setDirty(true);
  }
  function addLine() {
    setDraft((d) => d && ({ ...d, lines: [...d.lines, { name: "新分部", baseRevenue: "0", cagr: "0" }] }));
    setDirty(true);
  }
  function removeLine(i: number) {
    setDraft((d) => d && ({ ...d, lines: d.lines.filter((_, j) => j !== i) }));
    setDirty(true);
  }
  function setNum(key: keyof Omit<Draft, "lines">, v: string) {
    setDraft((d) => d && ({ ...d, [key]: v }));
    setDirty(true);
  }
  function resetDraft() {
    if (result) { setDraft(buildDraft(result)); setDirty(false); }
  }

  const unit = result?.assumptions?.currencyUnit ?? ""; // 亿/百万：用于 EV/股权/收入等总量
  // 每股价值单位 = 币种/股（元/$/HK$），与「亿」不同——每股是绝对货币单位，不带「亿」。
  const cur = result?.currency ?? "CNY";
  const perUnit = cur === "USD" ? "$" : cur === "HKD" ? "HK$" : "¥";
  const money = (v: number | undefined, digits = 2) =>
    v == null || !Number.isFinite(v) ? "—" : `${num(v, digits)}${unit}`;
  const perShareFmt = (v: number | undefined, digits = 2) =>
    v == null || !Number.isFinite(v) ? "—" : `${perUnit}${num(v, digits)}`;

  return (
    <div style={{ marginTop: 28 }}>
      <Styles />

      {/* ── 公司输入区 ── */}
      <div className="rf-card" style={{ padding: 22 }}>
        <label className="block" style={{ fontSize: 11.5, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 8 }}>公司名 *</label>
        <div className="flex gap-3 flex-wrap">
          <input className="rf-input" style={{ flex: "1 1 280px" }} value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="如：宁德时代 / Apple / 比亚迪…"
            onKeyDown={(e) => { if (e.key === "Enter" && !busy) void generate(); }} />
          <button type="button" className="rf-btn rf-btn-primary" disabled={busy || !company.trim()} onClick={() => void generate()}>
            {busy ? "建模中…" : "生成估值"}
          </button>
          {result && !busy && (
            <button type="button" className="rf-btn rf-btn-ghost" style={{ color: "var(--negative)" }} onClick={() => persist(null)}>清空</button>
          )}
        </div>
        {busy && (
          <div className="flex items-center gap-2.5" style={{ marginTop: 14, color: "var(--muted)", fontSize: 13 }}>
            <span className="rf-spin" /> 研究与建模中…（约 30-60 秒，AI 正在解构收入与成本结构）
          </div>
        )}
        {error && <p style={{ color: "var(--negative)", fontSize: 13, marginTop: 12, fontWeight: 500 }}>{error}</p>}
      </div>

      {/* ── 结果区：左假设栏 + 右结果 ── */}
      {result && draft && (
        <div className="rf-grid" style={{ marginTop: 22 }}>
          <AssumptionRail
            draft={draft} result={result} unit={unit} dirty={dirty} recomputing={recomputing}
            setNum={setNum} setLine={setLine} addLine={addLine} removeLine={removeLine}
            onRecompute={() => void recompute()} onReset={resetDraft}
          />

          <section className="flex flex-col" style={{ gap: 18, minWidth: 0 }}>
            {/* 警告条 */}
            {result.warnings && result.warnings.length > 0 && (
              <div className="rf-fade" style={{ animationDelay: "0ms", background: "#fff8e9", border: "1px solid #f0e3bd", borderRadius: 14, padding: "13px 16px" }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: "#8a6a14", letterSpacing: ".04em", textTransform: "uppercase", marginBottom: 6 }}>口径提示</div>
                <ul style={{ margin: 0, paddingLeft: 18, color: "#6f560f", fontSize: 13, lineHeight: 1.65 }}>
                  {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
            )}

            {/* Hero：每股价值区间 */}
            <Hero result={result} perUnit={perUnit} recomputing={recomputing} />

            {/* 四变体对比 */}
            <VariantPanel result={result} money={money} perShareFmt={perShareFmt} />

            {/* 收入结构 */}
            <RevenueSection result={result} unit={unit} money={money} />

            {/* 成本结构 */}
            <CostSection result={result} />

            {/* 预测：图 + 表 */}
            <ForecastSection result={result} unit={unit} />

            {/* 敏感性 */}
            {result.sensitivity && result.sensitivity.grid.length > 0 && (
              <Card title={`敏感性 · ${result.sensitivity.rowLabel} × ${result.sensitivity.colLabel}`} delay={300}>
                <SensitivityHeatmap s={result.sensitivity} unit={perUnit} base={result.valuation.fcff.perShare} />
              </Card>
            )}

            {/* 叙述 */}
            {result.narrative && (
              <Card title="估值叙述" delay={350}>
                <Narrative text={result.narrative} />
              </Card>
            )}

            {/* 完整报告 */}
            {result.html && <ReportSection html={result.html} frame={frame} />}
          </section>
        </div>
      )}
    </div>
  );
}

/* ════════════════════════ 左侧假设编辑栏 ════════════════════════ */
function AssumptionRail({
  draft, result, unit, dirty, recomputing, setNum, setLine, addLine, removeLine, onRecompute, onReset,
}: {
  draft: Draft; result: DcfResult; unit: string; dirty: boolean; recomputing: boolean;
  setNum: (k: keyof Omit<Draft, "lines">, v: string) => void;
  setLine: (i: number, patch: Partial<Draft["lines"][number]>) => void;
  addLine: () => void; removeLine: (i: number) => void;
  onRecompute: () => void; onReset: () => void;
}) {
  return (
    <aside className="rf-rail">
      <div className="flex items-center justify-between" style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)" }}>
        <b style={{ fontSize: 13.5 }}>假设与驱动</b>
        <button type="button" onClick={onRecompute} disabled={recomputing} className="rf-recalc">
          <span className={recomputing ? "rf-spin rf-spin-light" : ""} style={{ display: recomputing ? "inline-block" : "none" }} />
          {recomputing ? "重算中…" : "重算"}
        </button>
      </div>

      {dirty && !recomputing && (
        <div style={{ padding: "8px 16px", fontSize: 11.5, color: "var(--blue)", background: "var(--border-soft)", borderBottom: "1px solid var(--border)" }}>
          假设已修改，点击「重算」更新估值。
        </div>
      )}

      <div className="rf-rail-body thin-scroll">
        {/* 估值核心 */}
        <Group title="估值核心" open>
          <FieldGrid>
            <Field label="WACC" suffix="%" value={draft.wacc} onChange={(v) => setNum("wacc", v)} />
            <Field label="永续增长 g" suffix="%" value={draft.terminalG} onChange={(v) => setNum("terminalG", v)} />
            <Field label="预测年数" value={draft.forecastYears} onChange={(v) => setNum("forecastYears", v)} step="1" />
            <Field label="退出 EV/EBITDA" suffix="×" value={draft.exitEvEbitda} onChange={(v) => setNum("exitEvEbitda", v)} />
            <Field label="稀释股本" value={draft.sharesDiluted} onChange={(v) => setNum("sharesDiluted", v)} />
            <Field label={`净负债 ${unit}`} value={draft.netDebt} onChange={(v) => setNum("netDebt", v)} />
          </FieldGrid>
        </Group>

        {/* 成本结构 */}
        <Group title="成本结构（占收入 %）" open>
          <FieldGrid>
            <Field label="毛利率" suffix="%" value={draft.grossMarginPct} onChange={(v) => setNum("grossMarginPct", v)} />
            <Field label="销管 SG&A" suffix="%" value={draft.sgaPct} onChange={(v) => setNum("sgaPct", v)} />
            <Field label="研发 R&D" suffix="%" value={draft.rdPct} onChange={(v) => setNum("rdPct", v)} />
            <Field label="股权激励 SBC" suffix="%" value={draft.sbcPct} onChange={(v) => setNum("sbcPct", v)} />
            <Field label="折旧摊销 D&A" suffix="%" value={draft.daPct} onChange={(v) => setNum("daPct", v)} />
            <Field label="资本开支" suffix="%" value={draft.capexPct} onChange={(v) => setNum("capexPct", v)} />
            <Field label="营运资本/收入" suffix="%" value={draft.wcPctOfRev} onChange={(v) => setNum("wcPctOfRev", v)} />
            <Field label="税率" suffix="%" value={draft.taxRate} onChange={(v) => setNum("taxRate", v)} />
          </FieldGrid>
        </Group>

        {/* 收入分部 */}
        <Group title="收入分部" open>
          <div className="flex flex-col" style={{ gap: 10 }}>
            {draft.lines.map((l, i) => (
              <div key={i} className="rf-line">
                <div className="flex items-center gap-1.5" style={{ marginBottom: 7 }}>
                  <input className="rf-input rf-input-sm" style={{ flex: 1 }} value={l.name} placeholder="分部名"
                    onChange={(e) => setLine(i, { name: e.target.value })} />
                  <button type="button" className="rf-x" title="删除分部" aria-label="删除分部"
                    onClick={() => removeLine(i)} disabled={draft.lines.length <= 1}>×</button>
                </div>
                <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <Field label={`基期收入 ${unit}`} value={l.baseRevenue} onChange={(v) => setLine(i, { baseRevenue: v })} compact />
                  <Field label="CAGR" suffix="%" value={l.cagr} onChange={(v) => setLine(i, { cagr: v })} compact />
                </div>
              </div>
            ))}
            <button type="button" className="rf-add" onClick={addLine}>+ 添加收入分部</button>
          </div>
        </Group>

        <div style={{ padding: "12px 16px 16px", borderTop: "1px solid var(--border-soft)" }}>
          <button type="button" className="rf-btn rf-btn-ghost" style={{ width: "100%", justifyContent: "center" }}
            onClick={onReset} disabled={!dirty}>恢复 AI 原始假设</button>
        </div>
      </div>
    </aside>
  );
}

function Group({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} style={{ borderBottom: "1px solid var(--border-soft)" }}>
      <summary className="rf-summary">
        {title}
        <span className="cv" style={{ color: "var(--soft)", transition: "transform .2s" }}><Chevron /></span>
      </summary>
      <div style={{ padding: "2px 16px 16px" }}>{children}</div>
    </details>
  );
}
function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 9 }}>{children}</div>;
}
function Field({ label, value, onChange, suffix, step = "any", compact }: {
  label: string; value: string; onChange: (v: string) => void; suffix?: string; step?: string; compact?: boolean;
}) {
  return (
    <label className="flex flex-col" style={{ gap: 5 }}>
      <span style={{ fontSize: compact ? 9.5 : 10.5, color: "var(--muted)", letterSpacing: ".02em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={label}>{label}</span>
      <div className="rf-field">
        <input type="number" step={step} className="num" value={value} onChange={(e) => onChange(e.target.value)}
          style={{ width: "100%", border: 0, background: "transparent", outline: "none", fontSize: 12.5, color: "var(--ink)" }} />
        {suffix && <span style={{ fontSize: 10, color: "var(--soft)" }}>{suffix}</span>}
      </div>
    </label>
  );
}

/* ════════════════════════ 结果区块 ════════════════════════ */
function Hero({ result, perUnit, recomputing }: { result: DcfResult; perUnit: string; recomputing: boolean }) {
  const unit = perUnit; // 每股价值单位（币种/股）
  const r = result.valuation.rangePerShare;
  return (
    <div className="rf-hero rf-fade" style={{ animationDelay: "40ms", opacity: recomputing ? 0.72 : undefined, transition: "opacity .2s" }}>
      <div className="rf-hero-grid" />
      <div style={{ position: "relative", zIndex: 1 }}>
        <div className="flex items-baseline justify-between flex-wrap" style={{ gap: 10 }}>
          <div className="font-semibold tracking-tight" style={{ fontSize: 19, color: "#f2f6fc" }}>
            {result.company}
            {result.ticker && <span className="num" style={{ fontSize: 12.5, color: "#a9c2e6", marginLeft: 10 }}>{result.ticker}</span>}
          </div>
          <div className="flex items-center" style={{ gap: 12, fontSize: 11.5, color: "#a9c2e6" }}>
            {result.currency && <span>{result.currency}</span>}
            {result.asOf && <span>截至 {result.asOf}</span>}
          </div>
        </div>
        <div style={{ fontSize: 11, color: "#bcd3f2", marginTop: 18, letterSpacing: ".1em", textTransform: "uppercase" }}>每股内在价值区间</div>
        <div className="num" style={{ display: "flex", alignItems: "baseline", gap: 14, marginTop: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 20, color: "#9fb8da" }}>{unit}{num(r.min)}</span>
          <span style={{ fontSize: 46, fontWeight: 700, letterSpacing: "-.02em", color: "#fff", textShadow: "0 2px 16px rgba(80,150,230,.35)" }}>{unit}{num(r.median)}</span>
          <span style={{ fontSize: 20, color: "#9fb8da" }}>{unit}{num(r.max)}</span>
        </div>
        {/* 区间条：四变体离散度可视化 */}
        <RangeBar min={r.min} median={r.median} max={r.max} valuation={result.valuation} unit={unit} />
        <div style={{ fontSize: 11, color: "#8fa9cf", marginTop: 12 }}>
          区间 = 四变体每股价值跨度　|　◆ 主口径 FCFF · ● 其余三法 · 竖线为中位　|　单位 {unit || "—"}
        </div>
      </div>
    </div>
  );
}

/* 四变体每股价值离散度条：min–max 轴 + 中位竖线 + 四个变体标记点（主口径 FCFF 为菱形）。
 * 纯展示，数据全部来自既有 valuation；不改变任何计算/状态。 */
function RangeBar({ min, median, max, valuation, unit }: {
  min: number; median: number; max: number; valuation?: Valuation; unit: string;
}) {
  const span = max - min || 1;
  const clampPos = (v: number) => Math.max(0, Math.min(100, ((v - min) / span) * 100));
  const medianPos = clampPos(median);

  // 四变体标记（仅取有限值），主口径 FCFF 用菱形高亮。
  const markers = ([
    { key: "fcff", label: "FCFF", color: "#7fe3b4", primary: true },
    { key: "ebitda", label: "EBITDA", color: "#cfe0f7", primary: false },
    { key: "adjusted", label: "扣非", color: "#a9c2e6", primary: false },
    { key: "exSbc", label: "扣SBC", color: "#9fd4e6", primary: false },
  ] as const)
    .map((m) => ({ ...m, v: valuation?.[m.key]?.perShare }))
    .filter((m): m is typeof m & { v: number } => Number.isFinite(m.v));

  // 标签交替上/下，减少重叠。
  let above = true;
  const placed = markers
    .slice()
    .sort((a, b) => a.v - b.v)
    .map((m) => { const top = above; above = !above; return { ...m, above: top }; });

  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ position: "relative", height: 56 }}>
        {/* 轨道 */}
        <div style={{ position: "absolute", top: 25, left: 0, right: 0, height: 6, borderRadius: 6, background: "rgba(255,255,255,.14)" }} />
        <div style={{ position: "absolute", top: 25, left: 0, right: 0, height: 6, borderRadius: 6, background: "linear-gradient(90deg,rgba(120,170,225,.32),rgba(120,200,170,.55),rgba(120,170,225,.32))" }} />
        {/* 中位竖线 */}
        <div style={{ position: "absolute", top: 17, bottom: 17, left: `${medianPos}%`, width: 2, transform: "translateX(-1px)", background: "rgba(255,255,255,.85)", borderRadius: 2 }} />
        {/* 变体标记 + 标签 */}
        {placed.map((m) => {
          const left = clampPos(m.v);
          const size = m.primary ? 15 : 11;
          return (
            <div key={m.key} title={`${m.label} · ${unit}${num(m.v)}`}
              style={{ position: "absolute", top: 28, left: `${left}%`, transform: "translate(-50%,-50%)" }}>
              {/* 标记点：主口径菱形，其余圆形 */}
              <div style={{
                width: size, height: size, background: m.color,
                borderRadius: m.primary ? 3 : "50%",
                transform: m.primary ? "rotate(45deg)" : undefined,
                boxShadow: m.primary
                  ? "0 0 0 3px rgba(127,227,180,.3), 0 1px 4px rgba(0,0,0,.3)"
                  : "0 0 0 2px rgba(15,27,48,.45)",
              }} />
              {/* 标签：交替上下避让 */}
              <div className="num" style={{
                position: "absolute", left: "50%", transform: "translateX(-50%)",
                bottom: m.above ? 13 : undefined, top: m.above ? undefined : 13,
                whiteSpace: "nowrap", fontSize: 9.5, lineHeight: 1.25, textAlign: "center",
                color: m.primary ? "#eafff5" : "#bcd3f2", fontWeight: m.primary ? 700 : 500,
              }}>
                <span style={{ display: "block", letterSpacing: ".02em" }}>{m.label}</span>
                <span style={{ display: "block", opacity: .82 }}>{unit}{num(m.v)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VariantPanel({ result, money, perShareFmt }: { result: DcfResult; money: (v: number | undefined, d?: number) => string; perShareFmt: (v: number | undefined, d?: number) => string }) {
  const v = result.valuation;
  const rows: { key: string; label: string; val: VariantValue; primary?: boolean }[] = [
    { key: "fcff", label: "FCFF 标准", val: v.fcff, primary: true },
    { key: "ebitda", label: "EBITDA 法", val: v.ebitda },
    { key: "adjusted", label: "扣非 FCF", val: v.adjusted },
    { key: "exSbc", label: "扣 SBC FCF", val: v.exSbc },
  ];
  const shares = rows.map((r) => r.val?.perShare).filter(Number.isFinite) as number[];
  const minS = shares.length ? Math.min(...shares) : NaN;
  const maxS = shares.length ? Math.max(...shares) : NaN;
  return (
    <Card title="四变体估值对比" delay={90}>
      <div className="overflow-x-auto thin-scroll">
        <table className="rf-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>估值方法</th>
              <th style={{ textAlign: "right" }}>每股价值</th>
              <th style={{ textAlign: "right" }}>企业价值 EV</th>
              <th style={{ textAlign: "right" }}>股权价值</th>
              <th style={{ textAlign: "right" }}>终值占比</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isMin = r.val?.perShare === minS;
              const isMax = r.val?.perShare === maxS;
              return (
                <tr key={r.key} className="rf-row" style={r.primary ? { background: "var(--border-soft)" } : undefined}>
                  <td style={{ fontWeight: 600 }}>
                    {r.primary && <span className="rf-dot" />}
                    {r.label}
                    {r.primary && <span className="rf-tag">主口径</span>}
                  </td>
                  <td className="num" style={{ textAlign: "right", fontWeight: 700, color: r.primary ? "var(--positive)" : "var(--ink)" }}>
                    {perShareFmt(r.val?.perShare)}
                    {isMin && shares.length > 1 && <span className="rf-pill rf-pill-low">低</span>}
                    {isMax && shares.length > 1 && <span className="rf-pill rf-pill-high">高</span>}
                  </td>
                  <td className="num" style={{ textAlign: "right" }}>{money(r.val?.ev)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{money(r.val?.equity)}</td>
                  <td className="num" style={{ textAlign: "right", color: "var(--muted)" }}>{pct(r.val?.terminalPctEv)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function RevenueSection({ result, unit, money }: { result: DcfResult; unit: string; money: (v: number | undefined, d?: number) => string }) {
  const lines = result.decomposition.revenueLines;
  const total = lines.reduce((s, l) => s + (Number.isFinite(l.baseRevenue) ? l.baseRevenue : 0), 0) || 1;
  const palette = ["#1f3864", "#2e5a9e", "#2e75b6", "#5b9bd5", "#9dc3e6", "#c7ddf2", "#8aa9cf"];
  return (
    <Card title="收入结构解构" delay={140}>
      {/* 分部组成条 */}
      <div style={{ display: "flex", height: 16, borderRadius: 8, overflow: "hidden", marginBottom: 14, border: "1px solid var(--border)" }}>
        {lines.map((l, i) => {
          const w = ((Number.isFinite(l.baseRevenue) ? l.baseRevenue : 0) / total) * 100;
          return <div key={i} title={`${l.name} · ${w.toFixed(1)}%`} style={{ width: `${w}%`, background: palette[i % palette.length] }} />;
        })}
      </div>
      <div className="flex flex-wrap" style={{ gap: "6px 16px", marginBottom: 16 }}>
        {lines.map((l, i) => (
          <span key={i} className="flex items-center" style={{ gap: 6, fontSize: 11.5, color: "var(--muted)" }}>
            <i style={{ width: 10, height: 10, borderRadius: 3, background: palette[i % palette.length], display: "inline-block" }} />
            {l.name}
            <b className="num" style={{ color: "var(--ink)" }}>{(((Number.isFinite(l.baseRevenue) ? l.baseRevenue : 0) / total) * 100).toFixed(1)}%</b>
          </span>
        ))}
      </div>
      <div className="overflow-x-auto thin-scroll">
        <table className="rf-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>分部</th>
              <th style={{ textAlign: "right" }}>基期收入 ({unit || "—"})</th>
              <th style={{ textAlign: "right" }}>CAGR</th>
              <th style={{ textAlign: "left" }}>备注</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="rf-row">
                <td style={{ fontWeight: 600 }}>{l.name}</td>
                <td className="num" style={{ textAlign: "right" }}>{money(l.baseRevenue)}</td>
                <td className="num" style={{ textAlign: "right", color: "var(--positive)" }}>{pct(l.cagr)}</td>
                <td style={{ whiteSpace: "normal", color: "var(--muted)", fontSize: 12 }}>{l.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function CostSection({ result }: { result: DcfResult }) {
  const c = result.decomposition.costStructure;
  const items: [string, number][] = [
    ["毛利率", c.grossMarginPct], ["销管 SG&A", c.sgaPct], ["研发 R&D", c.rdPct],
    ["股权激励 SBC", c.sbcPct], ["折旧摊销 D&A", c.daPct], ["资本开支 Capex", c.capexPct],
    ["营运资本/收入", c.wcPctOfRev], ["税率", c.taxRate],
  ];
  const maxPct = Math.max(...items.map(([, v]) => (Number.isFinite(v) ? v : 0)), 0.0001);
  return (
    <Card title="成本结构" delay={190}>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 14 }}>
        {items.map(([label, v]) => (
          <div key={label}>
            <div className="flex items-baseline justify-between" style={{ marginBottom: 5 }}>
              <small style={{ fontSize: 10, letterSpacing: ".03em", textTransform: "uppercase", color: "var(--muted)" }}>{label}</small>
              <b className="num" style={{ fontSize: 14, fontWeight: 600 }}>{pct(v)}</b>
            </div>
            <div style={{ height: 5, borderRadius: 4, background: "var(--border-soft)", overflow: "hidden" }}>
              <div style={{ height: "100%", borderRadius: 4, width: `${Math.max(2, Math.min(100, ((Number.isFinite(v) ? v : 0) / maxPct) * 100))}%`, background: "linear-gradient(90deg,var(--navy),var(--blue))" }} />
            </div>
          </div>
        ))}
      </div>
      {c.note && (
        <p style={{ marginTop: 16, paddingTop: 12, borderTop: "1px dashed var(--border)", color: "var(--muted)", fontSize: 12, lineHeight: 1.65 }}>{c.note}</p>
      )}
    </Card>
  );
}

function ForecastSection({ result, unit }: { result: DcfResult; unit: string }) {
  const f = result.forecast;
  const a = result.assumptions;
  return (
    <Card title="财务预测" delay={240} right={<span style={{ fontSize: 11, color: "var(--soft)" }}>营收 vs FCFF · {unit || "—"}</span>}>
      <ForecastChart rows={f} unit={unit} />
      <div className="thin-scroll" style={{ maxHeight: 280, overflow: "auto", marginTop: 14, borderTop: "1px solid var(--border-soft)" }}>
        <table className="rf-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              {["年份", "营收", "EBIT", "NOPAT", "D&A", "Capex", "ΔWC", "SBC", "EBITDA", "FCFF", "FCFF(扣非)", "FCF(扣SBC)"].map((h, i) => (
                <th key={h} className="rf-sticky" style={{ textAlign: i === 0 ? "left" : "right" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {f.map((r) => (
              <tr key={r.year} className="rf-row">
                <td className="num" style={{ fontWeight: 600 }}>{r.year}</td>
                <td className="num" style={{ textAlign: "right" }}>{num(r.revenue)}</td>
                <td className="num" style={{ textAlign: "right" }}>{num(r.ebit)}</td>
                <td className="num" style={{ textAlign: "right" }}>{num(r.nopat)}</td>
                <td className="num" style={{ textAlign: "right" }}>{num(r.da)}</td>
                <td className="num" style={{ textAlign: "right", color: r.capex < 0 ? "var(--negative)" : undefined }}>{num(r.capex)}</td>
                <td className="num" style={{ textAlign: "right", color: r.dWc < 0 ? "var(--negative)" : undefined }}>{num(r.dWc)}</td>
                <td className="num" style={{ textAlign: "right" }}>{num(r.sbc)}</td>
                <td className="num" style={{ textAlign: "right" }}>{num(r.ebitda)}</td>
                <td className="num" style={{ textAlign: "right", fontWeight: 600, color: "var(--positive)" }}>{num(r.fcff)}</td>
                <td className="num" style={{ textAlign: "right" }}>{num(r.fcffAdj)}</td>
                <td className="num" style={{ textAlign: "right" }}>{num(r.fcfExSbc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: "var(--soft)", marginTop: 10, lineHeight: 1.6 }}>
        单位 {unit || "—"} · WACC {pct(a.wacc)} · 永续增长 g {pct(a.terminalG)} · 预测 {a.forecastYears} 年 · 稀释股本 {num(a.sharesDiluted)} · 净负债 {num(a.netDebt)} · 退出 EV/EBITDA {num(a.exitEvEbitda)}×
      </div>
    </Card>
  );
}

/* 营收（面积）+ FCFF（折线）双系列 SVG，沿用门户调色板。 */
function ForecastChart({ rows, unit }: { rows: ForecastRow[]; unit: string }) {
  if (!rows.length) return null;
  const W = 820, H = 220, padL = 8, padR = 8, padT = 16, padB = 26;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const rev = rows.map((r) => (Number.isFinite(r.revenue) ? r.revenue : 0));
  const fcff = rows.map((r) => (Number.isFinite(r.fcff) ? r.fcff : 0));
  const all = [...rev, ...fcff, 0];
  const max = Math.max(...all), min = Math.min(...all), range = max - min || 1;
  const x = (i: number) => padL + (rows.length === 1 ? innerW / 2 : (innerW * i) / (rows.length - 1));
  const y = (v: number) => padT + innerH * (1 - (v - min) / range);
  const zeroY = y(0);
  const revLine = rev.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const revArea = `${padL},${zeroY} ${revLine} ${x(rows.length - 1)},${zeroY}`;
  const fcffLine = fcff.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full block" style={{ maxHeight: 240 }} role="img" aria-label="营收与 FCFF 预测">
      <defs>
        <linearGradient id="dcf-rev" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2e75b6" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#2e75b6" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <line x1={padL} y1={zeroY} x2={W - padR} y2={zeroY} stroke="#e4e9f1" strokeWidth={1} />
      <polygon points={revArea} fill="url(#dcf-rev)" />
      <polyline points={revLine} fill="none" stroke="#2e5a9e" strokeWidth={2.2} />
      <polyline points={fcffLine} fill="none" stroke="#1f7a4d" strokeWidth={2.4} strokeDasharray="1 0" />
      {rev.map((v, i) => <circle key={`r${i}`} cx={x(i)} cy={y(v)} r={2.6} fill="#2e5a9e" />)}
      {fcff.map((v, i) => <circle key={`f${i}`} cx={x(i)} cy={y(v)} r={2.6} fill="#1f7a4d" />)}
      {rows.map((r, i) => (
        <text key={`x${i}`} x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="#8a97ab">{r.year}</text>
      ))}
      <g transform={`translate(${padL + 4},${padT - 4})`} fontSize="10.5">
        <rect x={0} y={-9} width={9} height={9} rx={2} fill="#2e5a9e" />
        <text x={13} y={-1} fill="#5f6c82">营收</text>
        <rect x={56} y={-9} width={9} height={9} rx={2} fill="#1f7a4d" />
        <text x={69} y={-1} fill="#5f6c82">FCFF</text>
      </g>
      <text x={W - padR} y={padT + 2} textAnchor="end" fontSize="10" fill="#8a97ab">峰值 {unit}{num(max, 0)}</text>
    </svg>
  );
}

function SensitivityHeatmap({ s, unit, base }: { s: Sensitivity; unit: string; base: number }) {
  const flat = s.grid.flat().filter(Number.isFinite);
  const min = flat.length ? Math.min(...flat) : 0;
  const max = flat.length ? Math.max(...flat) : 1;
  const range = max - min || 1;
  // 找到最接近 base（主口径每股价值）的单元作为中心标记。
  let ci = -1, cj = -1, best = Infinity;
  if (Number.isFinite(base)) {
    s.grid.forEach((row, i) => row.forEach((v, j) => {
      const d = Math.abs(v - base);
      if (d < best) { best = d; ci = i; cj = j; }
    }));
  }
  return (
    <div className="overflow-x-auto thin-scroll">
      <table style={{ borderCollapse: "separate", borderSpacing: 3, width: "100%", fontSize: 11.5 }}>
        <thead>
          <tr>
            <th style={{ fontWeight: 500, color: "var(--soft)", fontSize: 10.5, padding: 3 }} />
            {s.cols.map((c, j) => (
              <th key={j} className="num" style={{ fontWeight: 500, color: "var(--soft)", fontSize: 10.5, padding: 3, textAlign: "center" }}>{axis(c)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {s.rows.map((rowVal, i) => (
            <tr key={i}>
              <td className="num" style={{ color: "#3a4860", fontWeight: 500, textAlign: "right", paddingRight: 6, whiteSpace: "nowrap" }}>{axis(rowVal)}</td>
              {(s.grid[i] ?? []).map((v, j) => {
                const { bg, light } = heatColor((v - min) / range);
                const isCenter = i === ci && j === cj;
                return (
                  <td key={j} className="num" title={isCenter ? "基准（主口径）" : undefined}
                    style={{
                      background: bg, color: light ? "#fff" : "#0f2a44", textAlign: "center", borderRadius: 6,
                      padding: "7px 6px", fontWeight: isCenter ? 700 : 500, whiteSpace: "nowrap",
                      outline: isCenter ? "2px solid #0f1b30" : undefined, outlineOffset: isCenter ? -2 : undefined,
                      position: "relative",
                    }}>
                    {unit}{num(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center" style={{ gap: 8, marginTop: 10, fontSize: 10.5, color: "var(--soft)" }}>
        <span>低</span>
        <span style={{ height: 7, width: 120, borderRadius: 4, background: "linear-gradient(90deg,#fbe0da,#dcebf9,#9cc6ea,#2e75b6)" }} />
        <span>高</span>
        <span className="flex items-center" style={{ gap: 5 }}>
          <i style={{ width: 11, height: 11, borderRadius: 2, outline: "2px solid #0f1b30", outlineOffset: -2, display: "inline-block" }} /> 基准
        </span>
        <span style={{ marginLeft: "auto" }}>每股价值 · {s.rowLabel} × {s.colLabel} · 单位 {unit || "—"}</span>
      </div>
    </div>
  );
}

/* 轻量 markdown 渲染：标题 / 加粗 / 列表 / 段落，无需第三方依赖。 */
function Narrative({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**")
        ? <b key={i}>{part.slice(2, -2)}</b>
        : <span key={i}>{part}</span>);
  return (
    <div style={{ fontSize: 14, lineHeight: 1.75, color: "var(--ink)" }}>
      {blocks.map((b, i) => {
        const t = b.trim();
        if (/^#{1,6}\s/.test(t)) {
          const txt = t.replace(/^#{1,6}\s/, "");
          return <h4 key={i} style={{ fontSize: 14.5, fontWeight: 700, margin: i ? "16px 0 6px" : "0 0 6px", color: "var(--navy)" }}>{inline(txt)}</h4>;
        }
        const ls = t.split(/\n/).filter((x) => /^[-*]\s/.test(x.trim()));
        if (ls.length && ls.length === t.split(/\n/).length) {
          return (
            <ul key={i} style={{ margin: "6px 0", paddingLeft: 20 }}>
              {ls.map((li, j) => <li key={j} style={{ marginBottom: 3 }}>{inline(li.replace(/^[-*]\s/, ""))}</li>)}
            </ul>
          );
        }
        return <p key={i} style={{ margin: i ? "10px 0 0" : 0 }}>{inline(t)}</p>;
      })}
    </div>
  );
}

function ReportSection({ html, frame }: { html: string; frame: React.RefObject<HTMLIFrameElement | null> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rf-card rf-fade" style={{ animationDelay: "400ms", padding: 22 }}>
      <div className="flex items-center justify-between flex-wrap" style={{ gap: 12, marginBottom: open ? 14 : 0 }}>
        <div className="flex items-center" style={{ gap: 10 }}>
          <div className="rf-section-title" style={{ marginBottom: 0 }}>完整估值报告</div>
          <button type="button" className="rf-link" onClick={() => setOpen((o) => !o)}>{open ? "收起" : "展开报告"}</button>
        </div>
        {open && (
          <button type="button" className="rf-btn rf-btn-ghost" onClick={() => frame.current?.contentWindow?.print()}>打印 / 另存 PDF</button>
        )}
      </div>
      {open && (
        // sandbox 禁脚本：报告为纯静态 HTML；保留 allow-same-origin 以便父页调用 print()，allow-modals 供打印对话框。
        <iframe ref={frame} srcDoc={html} title="DCF 估值报告" sandbox="allow-same-origin allow-modals"
          style={{ width: "100%", height: "78vh", border: "1px solid var(--border)", borderRadius: 14, background: "#fff" }} />
      )}
    </div>
  );
}

/* 通用卡片：标题 + 渐入。 */
function Card({ title, right, delay = 0, children }: { title: string; right?: React.ReactNode; delay?: number; children: React.ReactNode }) {
  return (
    <div className="rf-card rf-fade" style={{ animationDelay: `${delay}ms`, padding: 22 }}>
      <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
        <div className="rf-section-title" style={{ marginBottom: 0 }}>{title}</div>
        {right}
      </div>
      {children}
    </div>
  );
}

function Chevron() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>;
}

/* ════════════════════════ 作用域样式 ════════════════════════ */
function Styles() {
  return (
    <style>{`
      .rf-grid { display: grid; gap: 20px; align-items: start; grid-template-columns: 1fr; }
      @media (min-width: 1024px) { .rf-grid { grid-template-columns: 320px 1fr; } }

      .rf-card { background: var(--surface); border: 1px solid var(--border); border-radius: 18px;
        box-shadow: 0 1px 2px rgba(15,27,48,.04), 0 18px 36px -28px rgba(15,27,48,.22); }
      .rf-section-title { font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: var(--blue); font-weight: 600; margin-bottom: 14px; }

      .rf-input { width: 100%; padding: 10px 13px; border-radius: 10px; font-size: 14px;
        border: 1px solid var(--border); background: var(--surface); color: var(--ink); outline: none; transition: border-color .15s, box-shadow .15s; }
      .rf-input:focus { border-color: var(--blue); box-shadow: 0 0 0 3px rgba(46,117,182,.14); }
      .rf-input-sm { padding: 7px 10px; font-size: 12.5px; }

      .rf-btn { display: inline-flex; align-items: center; gap: 7px; padding: 10px 22px; border-radius: 10px;
        font-weight: 600; font-size: 14px; cursor: pointer; border: 1px solid transparent; transition: transform .1s, box-shadow .15s, opacity .15s; }
      .rf-btn:disabled { opacity: .55; cursor: not-allowed; }
      .rf-btn:not(:disabled):active { transform: translateY(1px); }
      .rf-btn-primary { color: #fff; border: 0;
        background: linear-gradient(135deg,var(--navy),var(--navy2));
        box-shadow: 0 10px 22px -10px rgba(46,90,158,.8), inset 0 1px 0 rgba(255,255,255,.18); }
      .rf-btn-ghost { background: var(--surface); color: var(--ink); border: 1px solid var(--border); }
      .rf-btn-ghost:not(:disabled):hover { background: var(--border-soft); }

      .rf-link { font-size: 12.5px; font-weight: 600; color: var(--blue); background: none; border: 0; cursor: pointer; padding: 0; }
      .rf-link:hover { text-decoration: underline; }

      /* 假设栏 */
      .rf-rail { background: var(--surface); border: 1px solid var(--border); border-radius: 18px; overflow: hidden; align-self: start;
        box-shadow: 0 1px 2px rgba(15,27,48,.04), 0 18px 36px -30px rgba(15,27,48,.2); }
      @media (min-width: 1024px) { .rf-rail { position: sticky; top: 78px; } }
      .rf-rail-body { max-height: calc(100dvh - 220px); overflow: auto; }
      @media (max-width: 1023px) { .rf-rail-body { max-height: none; } }
      .rf-summary { display: flex; align-items: center; justify-content: space-between; cursor: pointer; user-select: none;
        padding: 12px 16px; font-weight: 600; font-size: 12.5px; color: var(--navy); }
      .rf-field { display: flex; align-items: center; gap: 6px; border-radius: 9px; background: #f7f9fc;
        border: 1px solid var(--border); padding: 7px 9px; transition: border-color .15s, box-shadow .15s; }
      .rf-field:focus-within { border-color: var(--blue); box-shadow: 0 0 0 3px rgba(46,117,182,.12); }
      .rf-line { border: 1px solid var(--border-soft); border-radius: 11px; padding: 10px; background: #fbfcfe; }
      .rf-x { width: 26px; height: 26px; flex: 0 0 auto; border-radius: 7px; border: 1px solid var(--border); background: var(--surface);
        color: var(--muted); font-size: 17px; line-height: 1; cursor: pointer; }
      .rf-x:hover:not(:disabled) { color: var(--negative); border-color: #f3c4c4; background: #fdecec; }
      .rf-x:disabled { opacity: .4; cursor: not-allowed; }
      .rf-add { width: 100%; padding: 8px; border-radius: 9px; border: 1px dashed var(--border); background: transparent;
        color: var(--blue); font-size: 12.5px; font-weight: 600; cursor: pointer; }
      .rf-add:hover { background: var(--border-soft); }
      .rf-recalc { display: inline-flex; align-items: center; gap: 7px; color: #fff; font-size: 13px; font-weight: 600;
        border: 0; border-radius: 10px; padding: 8px 15px; cursor: pointer;
        background: linear-gradient(135deg,var(--navy),var(--navy2));
        box-shadow: 0 8px 18px -9px rgba(46,90,158,.8), inset 0 1px 0 rgba(255,255,255,.2); }
      .rf-recalc:disabled { opacity: .7; cursor: progress; }

      /* hero */
      .rf-hero { position: relative; overflow: hidden; border-radius: 18px; padding: 24px 26px; color: #eaf2fd;
        background: radial-gradient(120% 120% at 88% -25%,rgba(70,150,210,.45),transparent 58%),linear-gradient(135deg,#16294a,#234b86);
        box-shadow: 0 24px 48px -26px rgba(20,40,80,.7); }
      .rf-hero-grid { position: absolute; inset: 0;
        background-image: linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);
        background-size: 32px 32px; -webkit-mask-image: radial-gradient(110% 90% at 82% 8%,#000,transparent 72%);
        mask-image: radial-gradient(110% 90% at 82% 8%,#000,transparent 72%); }

      /* tables */
      .rf-table { border-collapse: collapse; }
      .rf-table th { font-weight: 500; color: var(--soft); font-size: 11px; padding: 9px 11px;
        border-bottom: 1px solid var(--border); white-space: nowrap; letter-spacing: .02em; }
      .rf-table td { font-size: 13px; padding: 9px 11px; border-bottom: 1px solid var(--border-soft); white-space: nowrap; }
      .rf-row { transition: background .12s; }
      .rf-row:hover { background: var(--border-soft); }
      .rf-sticky { position: sticky; top: 0; background: var(--surface); z-index: 1; }

      .rf-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--positive); margin-right: 7px; vertical-align: middle; }
      .rf-tag { margin-left: 8px; font-size: 9.5px; font-weight: 700; letter-spacing: .04em; color: var(--positive);
        background: rgba(31,122,77,.1); border-radius: 5px; padding: 2px 6px; vertical-align: middle; }
      .rf-pill { margin-left: 7px; font-size: 9.5px; font-weight: 700; border-radius: 5px; padding: 1px 5px; vertical-align: middle; }
      .rf-pill-low { color: var(--muted); background: var(--border-soft); }
      .rf-pill-high { color: var(--positive); background: rgba(31,122,77,.1); }

      /* spinner + fade-in */
      .rf-spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid rgba(46,117,182,.25);
        border-top-color: var(--blue); display: inline-block; animation: rf-rot .7s linear infinite; }
      .rf-spin-light { border: 2px solid rgba(255,255,255,.35); border-top-color: #fff; }
      @keyframes rf-rot { to { transform: rotate(360deg); } }
      .rf-fade { opacity: 0; transform: translateY(8px); animation: rf-in .5s cubic-bezier(.22,.61,.36,1) forwards; }
      @keyframes rf-in { to { opacity: 1; transform: none; } }
      @media (prefers-reduced-motion: reduce) {
        .rf-fade { animation: none; opacity: 1; transform: none; }
        .rf-spin, .rf-spin-light { animation: none; }
      }
    `}</style>
  );
}
