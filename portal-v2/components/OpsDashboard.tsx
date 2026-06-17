"use client";

import { useEffect, useState } from "react";
import { loadJSON, saveJSON, clearJSON } from "@/lib/dashboard-store";

const KEY = "rf_dash_ops";

/** 上架率 / 出租率爬坡的单期记录。 */
interface RampPoint {
  period: string; // 如 "M1" / "2024Q1"
  listing: number; // 上架率 %
  occupancy: number; // 出租率 %
}

interface OpsState {
  project: string;
  asOf: string;
  pue: number; // 能耗 PUE
  revenue: number; // 收入（万元/年）
  opex: number; // 运维成本（万元/年）
  occupancy: number; // 当前出租率 %
  listing: number; // 当前上架率 %
  // 资管指标
  irr: number; // %
  yoc: number; // 稳定 YoC %
  valuation: number; // 退出估值（亿元）
  ebitda: number; // EBITDA（万元/年）
  ramp: RampPoint[];
}

const DEFAULTS: OpsState = {
  project: "示例 IDC 项目",
  asOf: "2024Q4",
  pue: 1.28,
  revenue: 18600,
  opex: 5200,
  occupancy: 82,
  listing: 76,
  irr: 25.5,
  yoc: 19.8,
  valuation: 11.12,
  ebitda: 13400,
  ramp: [
    { period: "M3", listing: 20, occupancy: 12 },
    { period: "M6", listing: 45, occupancy: 35 },
    { period: "M9", listing: 62, occupancy: 55 },
    { period: "M12", listing: 76, occupancy: 70 },
    { period: "M18", listing: 88, occupancy: 82 },
  ],
};

const card = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)",
} as const;
const input = {
  width: "100%", padding: "8px 11px", borderRadius: 9, fontSize: 13.5,
  border: "1px solid var(--border)", background: "var(--surface)",
} as const;

function num(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

export default function OpsDashboard() {
  const [st, setSt] = useState<OpsState>(DEFAULTS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSt(loadJSON(KEY, DEFAULTS));
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) saveJSON(KEY, st);
  }, [st, ready]);

  function patch(p: Partial<OpsState>) {
    setSt((s) => ({ ...s, ...p }));
  }
  function editRamp(i: number, p: Partial<RampPoint>) {
    patch({ ramp: st.ramp.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  }

  const noi = st.revenue - st.opex;
  const margin = st.revenue > 0 ? (noi / st.revenue) * 100 : 0;

  return (
    <div style={{ marginTop: 28 }} className="dash-print-root">
      <PrintStyles />

      <div className="rounded-[18px] p-5 mb-5 flex flex-wrap items-end gap-4" style={card}>
        <Field label="项目名称">
          <input style={{ ...input, minWidth: 220 }} value={st.project} onChange={(e) => patch({ project: e.target.value })} maxLength={60} />
        </Field>
        <Field label="数据截至">
          <input style={{ ...input, width: 120 }} value={st.asOf} onChange={(e) => patch({ asOf: e.target.value })} maxLength={16} />
        </Field>
        <span className="flex-1" />
        <button onClick={() => window.print()} className="font-semibold no-print"
          style={{ padding: "9px 18px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", fontSize: 13 }}>
          导出 / 打印
        </button>
        <button onClick={() => { if (confirm("确认重置为示例数据？本地存档将被清除。")) { clearJSON(KEY); setSt(DEFAULTS); } }}
          className="no-print" style={{ padding: "9px 16px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", fontSize: 13, color: "var(--muted)" }}>
          重置
        </button>
      </div>

      {/* 运营指标卡 */}
      <div className="grid gap-[14px] mb-6" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
        <Metric label="上架率" value={`${st.listing}%`} pos={st.listing >= 80} />
        <Metric label="出租率" value={`${st.occupancy}%`} pos={st.occupancy >= 80} />
        <Metric label="PUE 能耗" value={st.pue.toFixed(2)} pos={st.pue <= 1.3} neg={st.pue > 1.5} />
        <Metric label="年收入" value={`${st.revenue.toLocaleString()} 万`} />
        <Metric label="运维成本" value={`${st.opex.toLocaleString()} 万`} />
        <Metric label="NOI" value={`${noi.toLocaleString()} 万`} sub={`利润率 ${margin.toFixed(1)}%`} pos={noi > 0} />
      </div>

      {/* 录入 + 爬坡曲线 */}
      <div className="grid gap-[18px] mb-6" style={{ gridTemplateColumns: "1fr 1.3fr" }}>
        <section className="rounded-[18px] p-6" style={card}>
          <H>运营指标录入</H>
          <div className="grid gap-3" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <Field label="当前上架率（%）"><input style={input} type="number" value={st.listing} onChange={(e) => patch({ listing: num(e.target.value) })} /></Field>
            <Field label="当前出租率（%）"><input style={input} type="number" value={st.occupancy} onChange={(e) => patch({ occupancy: num(e.target.value) })} /></Field>
            <Field label="PUE 能耗"><input style={input} type="number" step="0.01" value={st.pue} onChange={(e) => patch({ pue: num(e.target.value) })} /></Field>
            <Field label="年收入（万元）"><input style={input} type="number" value={st.revenue} onChange={(e) => patch({ revenue: num(e.target.value) })} /></Field>
            <Field label="运维成本（万元）"><input style={input} type="number" value={st.opex} onChange={(e) => patch({ opex: num(e.target.value) })} /></Field>
            <Field label="EBITDA（万元）"><input style={input} type="number" value={st.ebitda} onChange={(e) => patch({ ebitda: num(e.target.value) })} /></Field>
          </div>
        </section>
        <section className="rounded-[18px] p-6" style={card}>
          <div className="flex items-center justify-between mb-1">
            <H>上架率 / 出租率爬坡</H>
            <button onClick={() => patch({ ramp: [...st.ramp, { period: `期${st.ramp.length + 1}`, listing: 0, occupancy: 0 }] })}
              className="no-print" style={addBtn}>+ 加一期</button>
          </div>
          <RampChart series={st.ramp} />
        </section>
      </div>

      {/* 爬坡明细表 */}
      <section className="rounded-[18px] p-6 mb-6" style={card}>
        <H>爬坡时间序列明细</H>
        <div className="overflow-x-auto thin-scroll">
          <table style={tbl}>
            <thead><tr style={thr}><th style={th}>期间</th><th style={th}>上架率（%）</th><th style={th}>出租率（%）</th><th style={th} /></tr></thead>
            <tbody>
              {st.ramp.map((p, i) => (
                <tr key={i} style={trow}>
                  <td style={td}><input style={cellInput} value={p.period} onChange={(e) => editRamp(i, { period: e.target.value })} /></td>
                  <td style={td}><input style={{ ...cellInput, width: 84 }} type="number" value={p.listing} onChange={(e) => editRamp(i, { listing: num(e.target.value) })} /></td>
                  <td style={td}><input style={{ ...cellInput, width: 84 }} type="number" value={p.occupancy} onChange={(e) => editRamp(i, { occupancy: num(e.target.value) })} /></td>
                  <td style={{ ...td, textAlign: "right" }}><DelBtn onClick={() => patch({ ramp: st.ramp.filter((_, k) => k !== i) })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 资管指标 */}
      <section className="rounded-[18px] p-6 mb-6" style={card}>
        <H>资管指标</H>
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
          <Field label="IRR（%）"><input style={input} type="number" step="0.1" value={st.irr} onChange={(e) => patch({ irr: num(e.target.value) })} /></Field>
          <Field label="稳定 YoC（%）"><input style={input} type="number" step="0.1" value={st.yoc} onChange={(e) => patch({ yoc: num(e.target.value) })} /></Field>
          <Field label="退出估值（亿元）"><input style={input} type="number" step="0.01" value={st.valuation} onChange={(e) => patch({ valuation: num(e.target.value) })} /></Field>
          <Field label="EBITDA（万元）"><input style={input} type="number" value={st.ebitda} onChange={(e) => patch({ ebitda: num(e.target.value) })} /></Field>
        </div>
        <div className="grid gap-[14px] mt-4" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
          <Metric label="IRR" value={`${st.irr}%`} pos={st.irr >= 12} />
          <Metric label="稳定 YoC" value={`${st.yoc}%`} pos={st.yoc >= 7} />
          <Metric label="退出估值" value={`¥${st.valuation} 亿`} />
          <Metric label="EBITDA" value={`${st.ebitda.toLocaleString()} 万`} />
        </div>
      </section>

      {/* 标准化资管报告 */}
      <AssetReport st={st} noi={noi} margin={margin} />
    </div>
  );
}

/* ---------- 复用小组件 ---------- */

const addBtn = { fontSize: 12, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 8, padding: "4px 10px", cursor: "pointer" } as const;
const tbl = { width: "100%", borderCollapse: "collapse" as const, fontSize: 13 };
const thr = { background: "#f4f6fb", color: "var(--muted)", fontSize: 11.5, textAlign: "left" as const };
const th = { padding: "7px 10px", fontWeight: 500 };
const trow = { borderTop: "1px solid var(--border)" };
const td = { padding: "5px 8px" };
const cellInput = { width: "100%", padding: "5px 8px", borderRadius: 7, fontSize: 13, border: "1px solid var(--border)", background: "var(--surface)" } as const;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (<label className="block"><span className="block mb-1.5" style={{ fontSize: 11.5, color: "var(--muted)" }}>{label}</span>{children}</label>);
}
function H({ children }: { children: React.ReactNode }) {
  return <div className="font-semibold tracking-tight mb-3" style={{ fontSize: 15 }}>{children}</div>;
}
function Metric({ label, value, sub, pos, neg }: { label: string; value: string; sub?: string; pos?: boolean; neg?: boolean }) {
  return (
    <div className="rounded-[14px] p-4" style={card}>
      <small className="block mb-1.5" style={{ fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)" }}>{label}</small>
      <b className="num" style={{ fontSize: 20, fontWeight: 600, color: pos ? "var(--positive)" : neg ? "#a13030" : undefined }}>{value}</b>
      {sub && <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>{sub}</div>}
    </div>
  );
}
function DelBtn({ onClick }: { onClick: () => void }) {
  return <button onClick={onClick} className="no-print" style={{ border: "none", background: "transparent", cursor: "pointer", color: "var(--muted)", fontSize: 13 }} title="删除">✕</button>;
}

/** 上架率 / 出租率双折线爬坡（SVG）。 */
function RampChart({ series }: { series: RampPoint[] }) {
  if (series.length === 0) return <p style={{ color: "var(--muted)", fontSize: 13 }}>暂无数据。</p>;
  const W = 820, H = 230, padL = 34, padR = 16, padB = 26, padT = 14;
  const innerW = W - padL - padR, innerH = H - padB - padT;
  const x = (i: number) => padL + (series.length === 1 ? innerW / 2 : (innerW * i) / (series.length - 1));
  const y = (v: number) => padT + innerH * (1 - Math.min(100, Math.max(0, v)) / 100);
  const lPts = series.map((s, i) => `${x(i)},${y(s.listing)}`).join(" ");
  const oPts = series.map((s, i) => `${x(i)},${y(s.occupancy)}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full block" style={{ maxHeight: 240 }}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={padL} y1={padT + innerH * t} x2={W - padR} y2={padT + innerH * t} stroke="#e4e9f1" strokeWidth={1} />
            <text x={padL - 6} y={padT + innerH * t + 3} fontSize={9.5} fill="#9aa6ba" textAnchor="end">{Math.round((1 - t) * 100)}</text>
          </g>
        ))}
        <polyline points={oPts} fill="none" stroke="#1f7a4d" strokeWidth={2.2} />
        {series.map((s, i) => (<circle key={`o${i}`} cx={x(i)} cy={y(s.occupancy)} r={2.6} fill="#1f7a4d" />))}
        <polyline points={lPts} fill="none" stroke="#2e75b6" strokeWidth={2.4} />
        {series.map((s, i) => (<circle key={`l${i}`} cx={x(i)} cy={y(s.listing)} r={2.8} fill="#2e75b6" />))}
        {series.map((s, i) => (<text key={`t${i}`} x={x(i)} y={H - 8} fontSize={10.5} fill="#8a96aa" textAnchor="middle">{s.period}</text>))}
      </svg>
      <div className="flex gap-4 pt-1" style={{ color: "var(--muted)", fontSize: 11.5 }}>
        <span className="flex items-center gap-1.5"><i className="inline-block rounded-sm" style={{ width: 11, height: 11, background: "#2e75b6" }} /> 上架率</span>
        <span className="flex items-center gap-1.5"><i className="inline-block rounded-sm" style={{ width: 11, height: 11, background: "#1f7a4d" }} /> 出租率</span>
      </div>
    </div>
  );
}

/** 标准化资管报告：把录入数据渲染为可打印的报告段落。 */
function AssetReport({ st, noi, margin }: { st: OpsState; noi: number; margin: number }) {
  const stab = st.ramp.length ? st.ramp[st.ramp.length - 1] : { listing: st.listing, occupancy: st.occupancy };
  return (
    <section className="rounded-[18px] p-7" style={{ ...card, background: "linear-gradient(135deg,#f8f4ea,#fdfbf6)", border: "1px solid #e8ddc4" }}>
      <div className="flex items-baseline justify-between mb-1">
        <H>资管报告（标准化）</H>
        <span style={{ fontSize: 11.5, color: "var(--muted)" }}>数据截至 {st.asOf}</span>
      </div>
      <div style={{ fontSize: 14, lineHeight: 1.85, color: "#2c3850" }}>
        <p style={{ marginBottom: 12 }}>
          <b>一、项目概况。</b>{st.project}截至 {st.asOf} 上架率达 <b className="num">{st.listing}%</b>、出租率 <b className="num">{st.occupancy}%</b>，
          PUE 能耗 <b className="num">{st.pue.toFixed(2)}</b>{st.pue <= 1.3 ? "（优于行业基准）" : "（仍有优化空间）"}。
        </p>
        <p style={{ marginBottom: 12 }}>
          <b>二、经营表现。</b>本期实现年化收入 <b className="num">{st.revenue.toLocaleString()}</b> 万元，运维成本 <b className="num">{st.opex.toLocaleString()}</b> 万元，
          NOI <b className="num">{noi.toLocaleString()}</b> 万元，NOI 利润率 <b className="num">{margin.toFixed(1)}%</b>，
          EBITDA <b className="num">{st.ebitda.toLocaleString()}</b> 万元。
        </p>
        <p style={{ marginBottom: 12 }}>
          <b>三、爬坡进度。</b>项目自运营以来，上架率/出租率按计划爬坡，最新一期达上架 <b className="num">{stab.listing}%</b>、
          出租 <b className="num">{stab.occupancy}%</b>，{stab.occupancy >= 80 ? "已接近稳定运营状态。" : "尚处于爬坡期，后续仍有提升空间。"}
        </p>
        <p style={{ marginBottom: 0 }}>
          <b>四、资管指标。</b>项目 IRR <b className="num">{st.irr}%</b>、稳定 YoC <b className="num">{st.yoc}%</b>，
          按当前经营假设退出估值约 <b className="num">¥{st.valuation}</b> 亿元。
          {st.irr >= 12 && st.yoc >= 7 ? "整体回报符合机构投资门槛。" : "回报指标低于门槛，建议复核假设与运营策略。"}
        </p>
      </div>
    </section>
  );
}

function PrintStyles() {
  return (
    <style>{`@media print {
      .no-print { display: none !important; }
      header { display: none !important; }
      .dash-print-root { margin-top: 0 !important; }
      input { border: none !important; background: transparent !important; padding: 0 !important; }
    }`}</style>
  );
}
