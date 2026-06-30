"use client";

import { useMemo, useState } from "react";
import { computeModel, PRESET_JAPAN, PRESETS, listPresets, type DcPhase } from "@/lib/dc/dcPlatformModel";

/* ════════════════════════ 数字格式化 ════════════════════════ */
function money(v: number | undefined | null, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function pct(v: number | undefined | null, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}
function moic(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}×`;
}

/* 标量配置覆盖（取自 PRESET_JAPAN）。 */
interface ScalarConfig {
  pricePerKwMonth: number;
  exitEvEbitda: number;
  ltvOnCapex: number;
  interestRate: number;
  rampMonths: number;
  holdYearsAfterStab: number;
}

const SEED_CONFIG: ScalarConfig = {
  pricePerKwMonth: PRESET_JAPAN.pricePerKwMonth,
  exitEvEbitda: PRESET_JAPAN.exitEvEbitda,
  ltvOnCapex: PRESET_JAPAN.ltvOnCapex,
  interestRate: PRESET_JAPAN.interestRate,
  rampMonths: PRESET_JAPAN.rampMonths,
  holdYearsAfterStab: PRESET_JAPAN.holdYearsAfterStab,
};

/* 从指定预设读取标量配置（缺失字段回退到现有值）。 */
function configFromPreset(key: string, fallback: ScalarConfig = SEED_CONFIG): ScalarConfig {
  const p: any = (PRESETS as any)[key] ?? PRESET_JAPAN;
  return {
    pricePerKwMonth: p.pricePerKwMonth ?? fallback.pricePerKwMonth,
    exitEvEbitda: p.exitEvEbitda ?? fallback.exitEvEbitda,
    ltvOnCapex: p.ltvOnCapex ?? fallback.ltvOnCapex,
    interestRate: p.interestRate ?? fallback.interestRate,
    rampMonths: p.rampMonths ?? fallback.rampMonths,
    holdYearsAfterStab: p.holdYearsAfterStab ?? fallback.holdYearsAfterStab,
  };
}

/* 深拷贝预设的 phases（绝不改动 PRESETS）。 */
const clonePresetPhases = (key: string): DcPhase[] =>
  structuredClone(((PRESETS as any)[key] ?? PRESET_JAPAN).phases) as DcPhase[];

const clonePhases = (): DcPhase[] => PRESET_JAPAN.phases.map((p) => ({ ...p }));

/* ════════════════════════ 主组件 ════════════════════════ */
export default function DcPlatformStudio() {
  const [presetKey, setPresetKey] = useState("japan");
  const [phases, setPhases] = useState<DcPhase[]>(() => clonePhases());
  const [config, setConfig] = useState<ScalarConfig>(() => ({ ...SEED_CONFIG }));

  const presets = useMemo(() => listPresets(), []);
  const model = useMemo(() => computeModel({ preset: presetKey, ...config, phases }), [presetKey, config, phases]);

  function setPhase(i: number, patch: Partial<DcPhase>) {
    setPhases((arr) => arr.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  }
  function setCfg(key: keyof ScalarConfig, v: number) {
    setConfig((c) => ({ ...c, [key]: v }));
  }
  /* 切换预设：重置 workbench 到该预设（phases 深拷贝、标量配置重读）。 */
  function applyPreset(k: string) {
    setPresetKey(k);
    setPhases(clonePresetPhases(k));
    setConfig(configFromPreset(k));
  }
  function reset() {
    applyPreset(presetKey);
  }

  const s = model.stabilized;
  const su = model.sourcesUses;
  const ret = model.returns;

  return (
    <div style={{ marginTop: 28 }}>
      <Styles />

      {/* ── 区域预设选择器 ── */}
      <div className="rf-preset-bar rf-fade" style={{ animationDelay: "20ms" }}>
        <label className="flex flex-col" style={{ gap: 5 }}>
          <span style={{ fontSize: 10.5, color: "var(--muted)", letterSpacing: ".02em", whiteSpace: "nowrap" }}>区域预设</span>
          <div className="rf-field rf-select">
            <select
              value={presetKey}
              onChange={(e) => applyPreset(e.target.value)}
              style={{ width: "100%", border: 0, background: "transparent", outline: "none", fontSize: 13, color: "var(--ink)", cursor: "pointer" }}
            >
              {presets.map((p) => (
                <option key={p.key} value={p.key}>
                  {`${p.region} · ${p.label}`} {p.calibrated ? "✅" : "⚠️"}
                </option>
              ))}
            </select>
          </div>
        </label>
      </div>

      {/* ── HERO ── */}
      <Hero stabilized={s} returns={ret} preset={model.preset} />

      {/* ── 稳定经济 + 资金来源去向 ── */}
      <div className="rf-grid2" style={{ marginTop: 20 }}>
        <Card title="稳定经济（精确值）" delay={60}>
          <div className="rf-metrics">
            <Metric label="总投资 Capex" value={`$${money(s.totalCapex)}m`} />
            <Metric label="扣 VAT Capex" value={`$${money(s.totalCapexExclVat)}m`} />
            <Metric label="稳定收入" value={`$${money(s.stabRevenue)}m`} />
            <Metric label="稳定 EBITDA" value={`$${money(s.stabEbitda)}m`} pos />
            <Metric label="EBITDA 率" value={pct(s.ebitdaMargin)} />
            <Metric label="稳定租金" value={`$${money(s.stabRent)}m`} />
            <Metric label="YoC（扣 VAT）" value={pct(s.yoc)} pos />
            <Metric label="退出 EV" value={`$${money(s.exitEv)}m`} />
          </div>
        </Card>

        <Card title="资金来源去向（精确值）" delay={100}>
          <div className="rf-metrics" style={{ marginBottom: 16 }}>
            <Metric label="股权 Equity" value={`$${money(su.equity)}m`} />
            <Metric label="短期/优先股本" value={`$${money(su.shortTermEquity)}m`} />
            <Metric label="债务 Debt" value={`$${money(su.debt)}m`} />
            <Metric label="合计 Total" value={`$${money(su.total)}m`} />
          </div>
          <StackBar equity={su.equity} shortTerm={su.shortTermEquity} debt={su.debt} total={su.total} />
        </Card>
      </div>

      {/* ── 分相明细 ── */}
      <Card title="分相明细" delay={140} className="rf-mt">
        <div className="overflow-x-auto thin-scroll">
          <table className="rf-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>相</th>
                <th style={{ textAlign: "right" }}>IT 负荷 (MW)</th>
                <th style={{ textAlign: "right" }}>Capex ($'m)</th>
                <th style={{ textAlign: "right" }}>稳定收入</th>
                <th style={{ textAlign: "right" }}>稳定 EBITDA</th>
                <th style={{ textAlign: "right" }}>EBITDA 率</th>
                <th style={{ textAlign: "right" }}>YoC</th>
                <th style={{ textAlign: "right" }}>债务</th>
                <th style={{ textAlign: "right" }}>退出 EV</th>
              </tr>
            </thead>
            <tbody>
              {model.phases.map((p: any, i: number) => (
                <tr key={i} className="rf-row">
                  <td style={{ fontWeight: 600 }}>{p.name}</td>
                  <td className="num" style={{ textAlign: "right" }}>{money(p.itLoadMW, 1)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{money(p.capex)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{money(p.stabRevenue)}</td>
                  <td className="num" style={{ textAlign: "right", fontWeight: 600, color: "var(--positive)" }}>{money(p.stabEbitda)}</td>
                  <td className="num" style={{ textAlign: "right", color: "var(--muted)" }}>{pct(p.ebitdaMargin)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{pct(p.yoc)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{money(p.debt)}</td>
                  <td className="num" style={{ textAlign: "right" }}>{money(p.exitEv)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ── 假设编辑 ── */}
      <Card title="假设编辑 · 实时重算" delay={180} className="rf-mt"
        right={<button type="button" className="rf-btn rf-btn-ghost rf-btn-sm" onClick={reset}>重置当前案例</button>}>
        <div style={{ fontSize: 11.5, color: "var(--soft)", marginBottom: 14 }}>
          每相可改 IT 负荷 / fit-out capex / 年租金 / 稳定收入 / 稳定 EBITDA，所有输入即时驱动上方测算。
        </div>
        <div className="overflow-x-auto thin-scroll">
          <table className="rf-table rf-edit-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>相</th>
                <th style={{ textAlign: "right" }}>IT 负荷 (MW)</th>
                <th style={{ textAlign: "right" }}>fit-out capex</th>
                <th style={{ textAlign: "right" }}>年租金</th>
                <th style={{ textAlign: "right" }}>稳定收入</th>
                <th style={{ textAlign: "right" }}>稳定 EBITDA</th>
              </tr>
            </thead>
            <tbody>
              {phases.map((p, i) => (
                <tr key={i} className="rf-row">
                  <td style={{ fontWeight: 600 }}>{p.name}</td>
                  <td><NumCell value={p.itLoadMW} onChange={(v) => setPhase(i, { itLoadMW: v })} /></td>
                  <td><NumCell value={p.devCapex} onChange={(v) => setPhase(i, { devCapex: v })} /></td>
                  <td><NumCell value={p.rentPerYear ?? 0} onChange={(v) => setPhase(i, { rentPerYear: v })} /></td>
                  <td><NumCell value={p.stabRevenue ?? 0} onChange={(v) => setPhase(i, { stabRevenue: v })} /></td>
                  <td><NumCell value={p.stabEbitda ?? 0} onChange={(v) => setPhase(i, { stabEbitda: v })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rf-scalars">
          <ScalarField label="退出 EV/EBITDA" suffix="×" value={config.exitEvEbitda} onChange={(v) => setCfg("exitEvEbitda", v)} />
          <ScalarField label="LTV / Capex" suffix="%" value={config.ltvOnCapex * 100} onChange={(v) => setCfg("ltvOnCapex", v / 100)} />
          <ScalarField label="利率" suffix="%" value={config.interestRate * 100} onChange={(v) => setCfg("interestRate", v / 100)} />
          <ScalarField label="稳定后持有年数" value={config.holdYearsAfterStab} step="1" onChange={(v) => setCfg("holdYearsAfterStab", v)} />
        </div>
      </Card>

      {/* ── 年度现金流 ── */}
      <Card title="年度现金流" delay={220} className="rf-mt"
        right={<span style={{ fontSize: 11, color: "var(--soft)" }}>无杠杆 vs 杠杆 · $'m · 负值红 / 正值绿</span>}>
        <CashflowChart unlevered={model.annualCashflows.unlevered} levered={model.annualCashflows.levered} />
        <div className="overflow-x-auto thin-scroll" style={{ marginTop: 14 }}>
          <table className="rf-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>口径</th>
                {model.annualCashflows.unlevered.map((_: number, y: number) => (
                  <th key={y} style={{ textAlign: "right" }}>Y{y}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <CashflowRow label="无杠杆" cf={model.annualCashflows.unlevered} />
              <CashflowRow label="杠杆" cf={model.annualCashflows.levered} />
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/* ════════════════════════ HERO ════════════════════════ */
function Hero({ stabilized, returns, preset }: { stabilized: any; returns: any; preset?: any }) {
  const cur = preset?.currency ? ` ${preset.currency}` : "";
  const headline = [
    { label: "总 IT 负荷", value: `${money(stabilized.totalMW, 1)} MW` },
    { label: `总投资${cur}`, value: `$${money(stabilized.totalCapex)}m` },
    { label: `稳定 EBITDA${cur}`, value: `$${money(stabilized.stabEbitda)}m` },
    { label: "YoC", value: pct(stabilized.yoc) },
    { label: `退出 EV${cur}`, value: `$${money(stabilized.exitEv)}m` },
  ];
  const strip = [
    { label: "无杠杆 IRR", value: pct(returns.unleveredIrr) },
    { label: "杠杆 IRR", value: pct(returns.leveredIrr), accent: true },
    { label: "无杠杆 MoIC", value: moic(returns.unleveredMoic) },
    { label: "杠杆 MoIC", value: moic(returns.leveredMoic), accent: true },
  ];
  return (
    <div className="rf-hero rf-fade" style={{ animationDelay: "40ms" }}>
      <div className="rf-hero-grid" />
      <div style={{ position: "relative", zIndex: 1 }}>
        <div className="flex items-center flex-wrap" style={{ gap: 10 }}>
          <div style={{ fontSize: 11, color: "#bcd3f2", letterSpacing: ".1em", textTransform: "uppercase" }}>数据中心平台 · 合并稳定经济</div>
          {preset?.region && (
            <span style={{ fontSize: 11, fontWeight: 600, color: "#eaf2fd", padding: "2px 9px", borderRadius: 999, background: "rgba(255,255,255,.1)", border: "1px solid rgba(255,255,255,.18)" }}>
              {preset.region}
            </span>
          )}
          {preset && (
            <span
              style={{
                fontSize: 10.5, fontWeight: 700, letterSpacing: ".02em", padding: "2px 9px", borderRadius: 999,
                color: preset.calibrated ? "#0f3d28" : "#3d2c08",
                background: preset.calibrated ? "#7fe3b4" : "#f2c879",
              }}
            >
              {preset.calibrated ? "已校准" : "Headline 未校准"}
            </span>
          )}
        </div>
        {preset?.note && (
          <div style={{ fontSize: 10.5, color: "#9fb8da", marginTop: 8, lineHeight: 1.5, maxWidth: 720 }}>{preset.note}</div>
        )}
        <div className="rf-hero-headline">
          {headline.map((h) => (
            <div key={h.label}>
              <small className="block" style={{ fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: "#9fb8da", marginBottom: 6 }}>{h.label}</small>
              <b className="num" style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-.01em", color: "#fff" }}>{h.value}</b>
            </div>
          ))}
        </div>
        <div className="rf-hero-strip">
          {strip.map((r) => (
            <div key={r.label} className="rf-hero-stripcell">
              <small className="block" style={{ fontSize: 10, letterSpacing: ".06em", textTransform: "uppercase", color: "#9fb8da", marginBottom: 4 }}>{r.label}</small>
              <b className="num" style={{ fontSize: 19, fontWeight: 700, color: r.accent ? "#7fe3b4" : "#eaf2fd" }}>{r.value}</b>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 11, color: "#8fa9cf", marginTop: 14, lineHeight: 1.5 }}>
          IRR / MoIC 为模型方法（年度近似）；稳定经济与资金来源去向为精确值。
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════ 子组件 ════════════════════════ */
function Metric({ label, value, pos }: { label: string; value: string; pos?: boolean }) {
  return (
    <div>
      <small className="block" style={{ fontSize: 10, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 5 }}>{label}</small>
      <b className="num" style={{ fontSize: 17, fontWeight: 600, color: pos ? "var(--positive)" : "var(--ink)" }}>{value}</b>
    </div>
  );
}

function StackBar({ equity, shortTerm, debt, total }: { equity: number; shortTerm: number; debt: number; total: number }) {
  const t = total || 1;
  const segs = [
    { key: "equity", label: "股权", v: equity, color: "#2e5a9e" },
    { key: "short", label: "短期/优先", v: shortTerm, color: "#2e75b6" },
    { key: "debt", label: "债务", v: debt, color: "#9dc3e6" },
  ];
  return (
    <div>
      <div style={{ display: "flex", height: 18, borderRadius: 8, overflow: "hidden", border: "1px solid var(--border)" }}>
        {segs.map((sg) => {
          const w = (Math.max(0, sg.v) / t) * 100;
          return <div key={sg.key} title={`${sg.label} · ${pct(sg.v / t)}`} style={{ width: `${w}%`, background: sg.color }} />;
        })}
      </div>
      <div className="flex flex-wrap" style={{ gap: "6px 16px", marginTop: 12 }}>
        {segs.map((sg) => (
          <span key={sg.key} className="flex items-center" style={{ gap: 6, fontSize: 11.5, color: "var(--muted)" }}>
            <i style={{ width: 10, height: 10, borderRadius: 3, background: sg.color, display: "inline-block" }} />
            {sg.label}
            <b className="num" style={{ color: "var(--ink)" }}>{pct(sg.v / t)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function NumCell({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="rf-field" style={{ minWidth: 92 }}>
      <input type="number" step="any" className="num" value={Number.isFinite(value) ? value : 0}
        onChange={(e) => { const x = parseFloat(e.target.value); onChange(Number.isFinite(x) ? x : 0); }}
        style={{ width: "100%", border: 0, background: "transparent", outline: "none", fontSize: 12.5, color: "var(--ink)", textAlign: "right" }} />
    </div>
  );
}

function ScalarField({ label, value, onChange, suffix, step = "any" }: {
  label: string; value: number; onChange: (v: number) => void; suffix?: string; step?: string;
}) {
  return (
    <label className="flex flex-col" style={{ gap: 5 }}>
      <span style={{ fontSize: 10.5, color: "var(--muted)", letterSpacing: ".02em", whiteSpace: "nowrap" }}>{label}</span>
      <div className="rf-field">
        <input type="number" step={step} className="num" value={Number.isFinite(value) ? value : 0}
          onChange={(e) => { const x = parseFloat(e.target.value); onChange(Number.isFinite(x) ? x : 0); }}
          style={{ width: "100%", border: 0, background: "transparent", outline: "none", fontSize: 12.5, color: "var(--ink)" }} />
        {suffix && <span style={{ fontSize: 10, color: "var(--soft)" }}>{suffix}</span>}
      </div>
    </label>
  );
}

function CashflowRow({ label, cf }: { label: string; cf: number[] }) {
  return (
    <tr className="rf-row">
      <td style={{ fontWeight: 600 }}>{label}</td>
      {cf.map((v, y) => (
        <td key={y} className="num" style={{ textAlign: "right", color: v < 0 ? "var(--negative)" : v > 0 ? "var(--positive)" : "var(--soft)" }}>
          {money(v)}
        </td>
      ))}
    </tr>
  );
}

/* 双系列年度现金流 CSS 柱状图（零轴对称，负值红、正值绿）。 */
function CashflowChart({ unlevered, levered }: { unlevered: number[]; levered: number[] }) {
  const all = [...unlevered, ...levered, 0];
  const max = Math.max(...all);
  const min = Math.min(...all);
  const span = max - min || 1;
  const years = Math.max(unlevered.length, levered.length);
  const zeroPct = (max / span) * 100; // 距顶部百分比（零线位置）

  const bar = (v: number, color: string) => {
    const h = (Math.abs(v) / span) * 100;
    if (v >= 0) return { bottom: `${zeroPct}%`, height: `${h}%`, background: color };
    return { top: `${zeroPct}%`, height: `${h}%`, background: color };
  };

  return (
    <div className="rf-cf">
      <div className="rf-cf-plot">
        <div className="rf-cf-zero" style={{ top: `${zeroPct}%` }} />
        {Array.from({ length: years }).map((_, y) => {
          const u = unlevered[y] ?? 0;
          const l = levered[y] ?? 0;
          return (
            <div key={y} className="rf-cf-col">
              <div className="rf-cf-bars">
                <span className="rf-cf-bar" title={`无杠杆 Y${y} · ${money(u)}`}
                  style={bar(u, u < 0 ? "#c0504d" : "#1f7a4d")} />
                <span className="rf-cf-bar rf-cf-bar-l" title={`杠杆 Y${y} · ${money(l)}`}
                  style={bar(l, l < 0 ? "#e08e8b" : "#5bbd8c")} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="rf-cf-axis">
        {Array.from({ length: years }).map((_, y) => <span key={y}>Y{y}</span>)}
      </div>
      <div className="flex items-center" style={{ gap: 16, marginTop: 8, fontSize: 10.5, color: "var(--soft)" }}>
        <span className="flex items-center" style={{ gap: 5 }}><i style={{ width: 10, height: 10, borderRadius: 2, background: "#1f7a4d", display: "inline-block" }} /> 无杠杆</span>
        <span className="flex items-center" style={{ gap: 5 }}><i style={{ width: 10, height: 10, borderRadius: 2, background: "#5bbd8c", display: "inline-block" }} /> 杠杆</span>
      </div>
    </div>
  );
}

/* ════════════════════════ 通用卡片 ════════════════════════ */
function Card({ title, right, delay = 0, className, children }: { title: string; right?: React.ReactNode; delay?: number; className?: string; children: React.ReactNode }) {
  return (
    <div className={`rf-card rf-fade ${className ?? ""}`} style={{ animationDelay: `${delay}ms`, padding: 22 }}>
      <div className="flex items-center justify-between flex-wrap" style={{ gap: 10, marginBottom: 16 }}>
        <div className="rf-section-title" style={{ marginBottom: 0 }}>{title}</div>
        {right}
      </div>
      {children}
    </div>
  );
}

/* ════════════════════════ 作用域样式 ════════════════════════ */
function Styles() {
  return (
    <style>{`
      .rf-grid2 { display: grid; gap: 20px; align-items: start; grid-template-columns: 1fr; }
      @media (min-width: 900px) { .rf-grid2 { grid-template-columns: 1.2fr 1fr; } }
      .rf-mt { margin-top: 20px; }

      .rf-card { background: var(--surface); border: 1px solid var(--border); border-radius: 18px;
        box-shadow: 0 1px 2px rgba(15,27,48,.04), 0 18px 36px -28px rgba(15,27,48,.22); }
      .rf-section-title { font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: #2e75b6; font-weight: 600; }

      .rf-metrics { display: grid; grid-template-columns: repeat(auto-fill,minmax(120px,1fr)); gap: 16px; }

      .rf-btn { display: inline-flex; align-items: center; gap: 7px; padding: 10px 22px; border-radius: 10px;
        font-weight: 600; font-size: 14px; cursor: pointer; border: 1px solid transparent; transition: transform .1s, box-shadow .15s, opacity .15s; }
      .rf-btn:disabled { opacity: .55; cursor: not-allowed; }
      .rf-btn:not(:disabled):active { transform: translateY(1px); }
      .rf-btn-sm { padding: 7px 14px; font-size: 12.5px; }
      .rf-btn-ghost { background: var(--surface); color: var(--ink); border: 1px solid var(--border); }
      .rf-btn-ghost:not(:disabled):hover { background: var(--border-soft); }

      .rf-field { display: flex; align-items: center; gap: 6px; border-radius: 9px; background: #f7f9fc;
        border: 1px solid var(--border); padding: 7px 9px; transition: border-color .15s, box-shadow .15s; }
      .rf-field:focus-within { border-color: #2e75b6; box-shadow: 0 0 0 3px rgba(46,117,182,.12); }

      .rf-preset-bar { margin-bottom: 16px; max-width: 460px; }
      .rf-select { padding: 6px 9px; }
      .rf-select select { appearance: none; -webkit-appearance: none; padding-right: 4px; }

      .rf-scalars { display: grid; grid-template-columns: repeat(auto-fill,minmax(150px,1fr)); gap: 12px;
        margin-top: 18px; padding-top: 16px; border-top: 1px dashed var(--border); }

      /* hero */
      .rf-hero { position: relative; overflow: hidden; border-radius: 18px; padding: 24px 26px; color: #eaf2fd;
        background: radial-gradient(120% 120% at 88% -25%,rgba(70,150,210,.45),transparent 58%),linear-gradient(135deg,#16294a,#234b86);
        box-shadow: 0 24px 48px -26px rgba(20,40,80,.7); }
      .rf-hero-grid { position: absolute; inset: 0;
        background-image: linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);
        background-size: 32px 32px; -webkit-mask-image: radial-gradient(110% 90% at 82% 8%,#000,transparent 72%);
        mask-image: radial-gradient(110% 90% at 82% 8%,#000,transparent 72%); }
      .rf-hero-headline { display: grid; grid-template-columns: repeat(auto-fit,minmax(120px,1fr)); gap: 18px; margin-top: 16px; }
      .rf-hero-strip { display: grid; grid-template-columns: repeat(auto-fit,minmax(120px,1fr)); gap: 14px;
        margin-top: 20px; padding-top: 18px; border-top: 1px solid rgba(255,255,255,.14); }
      .rf-hero-stripcell { }

      /* tables */
      .rf-table { border-collapse: collapse; }
      .rf-table th { font-weight: 500; color: var(--soft); font-size: 11px; padding: 9px 11px;
        border-bottom: 1px solid var(--border); white-space: nowrap; letter-spacing: .02em; }
      .rf-table td { font-size: 13px; padding: 9px 11px; border-bottom: 1px solid var(--border-soft); white-space: nowrap; }
      .rf-edit-table td { padding: 6px 8px; }
      .rf-row { transition: background .12s; }
      .rf-row:hover { background: var(--border-soft); }

      /* cashflow chart */
      .rf-cf { width: 100%; }
      .rf-cf-plot { position: relative; display: flex; align-items: stretch; gap: 6px; height: 180px; }
      .rf-cf-zero { position: absolute; left: 0; right: 0; height: 1px; background: var(--border); }
      .rf-cf-col { flex: 1; position: relative; min-width: 0; }
      .rf-cf-bars { position: absolute; inset: 0; display: flex; justify-content: center; gap: 3px; }
      .rf-cf-bar { position: absolute; width: 38%; border-radius: 3px 3px 0 0; left: 12%; }
      .rf-cf-bar-l { left: 50%; border-radius: 3px 3px 0 0; }
      .rf-cf-axis { display: flex; gap: 6px; margin-top: 6px; }
      .rf-cf-axis span { flex: 1; text-align: center; font-size: 10px; color: var(--soft); min-width: 0; }

      /* fade-in */
      .rf-fade { opacity: 0; transform: translateY(8px); animation: rf-in .5s cubic-bezier(.22,.61,.36,1) forwards; }
      @keyframes rf-in { to { opacity: 1; transform: none; } }
      @media (prefers-reduced-motion: reduce) {
        .rf-fade { animation: none; opacity: 1; transform: none; }
      }
    `}</style>
  );
}
