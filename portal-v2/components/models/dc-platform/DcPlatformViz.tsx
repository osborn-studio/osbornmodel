"use client";

// 右侧输出半区：从 components/DcPlatformStudio.tsx 逐字迁移的结果展示子组件（Hero/Metric/StackBar/
// CashflowRow/CashflowChart/Card），末尾的 DcPlatformViz 编排组件渲染与原主体结果区完全相同的 JSX
// （稳定经济 + 资金来源去向 + 分相明细 + 年度现金流）。

import { money, pct, moic } from "@/lib/models/dc-platform/format";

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

/* ════════════════════════ 编排组件 ════════════════════════ */
// 渲染与原 DcPlatformStudio 主体结果区（Hero + 稳定经济/资金来源去向 + 分相明细 + 年度现金流）完全相同的 JSX。
export function DcPlatformViz({ model }: { model: any }) {
  const s = model.stabilized;
  const su = model.sourcesUses;
  const ret = model.returns;

  return (
    <>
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
                <th style={{ textAlign: "right" }}>Capex (USD m)</th>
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

      {/* ── 年度现金流 ── */}
      <Card title="年度现金流" delay={220} className="rf-mt"
        right={<span style={{ fontSize: 11, color: "var(--soft)" }}>无杠杆 vs 杠杆 · USD m · 负值红 / 正值绿</span>}>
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
    </>
  );
}
