"use client";

import { useEffect, useState } from "react";
import { loadJSON, saveJSON, clearJSON } from "@/lib/dashboard-store";

const KEY = "rf_dash_market";

/** 租金/价格走势的单期记录。 */
interface TrendPoint {
  period: string; // 如 "2024Q1"
  rent: number; // 租金水平（元/㎡/月）
  price: number; // 成交单价（元/㎡）
}
interface Competitor {
  name: string;
  share: number; // 市场份额 %
  note: string;
}
interface Tenant {
  name: string;
  demand: number; // 需求面积（㎡）
  industry: string;
}
interface DealRow {
  name: string;
  area: number; // 面积（㎡）
  price: number; // 总价（万元）
}

interface MarketState {
  region: string;
  asOf: string;
  supply: number; // 供给量（万㎡）
  demand: number; // 需求量（万㎡）
  vacancy: number; // 空置率 %
  rentLevel: number; // 当前租金水平（元/㎡/月）
  competitors: Competitor[];
  tenants: Tenant[];
  trend: TrendPoint[];
  landDeals: DealRow[]; // 土地成交
  matureDeals: DealRow[]; // 成熟项目交易
}

const DEFAULTS: MarketState = {
  region: "示例园区 · 一线城市",
  asOf: "2024Q4",
  supply: 320,
  demand: 285,
  vacancy: 11.2,
  rentLevel: 48,
  competitors: [
    { name: "竞品 A 产业园", share: 28, note: "近期扩容 12 万㎡" },
    { name: "竞品 B 物流园", share: 19, note: "高标仓，租金溢价" },
  ],
  tenants: [
    { name: "头部电商租户", demand: 45000, industry: "电商仓配" },
    { name: "第三方物流", demand: 28000, industry: "3PL" },
  ],
  trend: [
    { period: "2024Q1", rent: 44, price: 9800 },
    { period: "2024Q2", rent: 45.5, price: 10100 },
    { period: "2024Q3", rent: 47, price: 10400 },
    { period: "2024Q4", rent: 48, price: 10600 },
  ],
  landDeals: [
    { name: "地块 Y-12", area: 60000, price: 36000 },
    { name: "地块 Y-15", area: 42000, price: 25200 },
  ],
  matureDeals: [
    { name: "成熟项目 M-1", area: 88000, price: 132000 },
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

export default function MarketDashboard() {
  const [st, setSt] = useState<MarketState>(DEFAULTS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSt(loadJSON(KEY, DEFAULTS));
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) saveJSON(KEY, st);
  }, [st, ready]);

  function patch(p: Partial<MarketState>) {
    setSt((s) => ({ ...s, ...p }));
  }

  const balance = st.supply - st.demand;
  const absorption = st.supply > 0 ? (st.demand / st.supply) * 100 : 0;
  const rentDelta = st.trend.length >= 2 ? st.trend[st.trend.length - 1].rent - st.trend[0].rent : 0;

  return (
    <div style={{ marginTop: 28 }} className="dash-print-root">
      <PrintStyles />

      {/* 顶部：区域 / 期间 / 操作 */}
      <div className="rounded-[18px] p-5 mb-5 flex flex-wrap items-end gap-4" style={card}>
        <Field label="区域 / 项目">
          <input style={{ ...input, minWidth: 220 }} value={st.region} onChange={(e) => patch({ region: e.target.value })} maxLength={60} />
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

      {/* 指标卡 */}
      <div className="grid gap-[14px] mb-6" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))" }}>
        <Metric label="供给量" value={`${st.supply.toLocaleString()} 万㎡`} />
        <Metric label="需求量" value={`${st.demand.toLocaleString()} 万㎡`} />
        <Metric label="供需缺口" value={`${balance >= 0 ? "+" : ""}${balance.toLocaleString()} 万㎡`} pos={balance <= 0} neg={balance > 0} />
        <Metric label="去化率" value={`${absorption.toFixed(1)}%`} pos={absorption >= 90} />
        <Metric label="空置率" value={`${st.vacancy.toFixed(1)}%`} pos={st.vacancy <= 10} neg={st.vacancy > 15} />
        <Metric label="当前租金" value={`${st.rentLevel} 元/㎡/月`} sub={`较期初 ${rentDelta >= 0 ? "+" : ""}${rentDelta.toFixed(1)}`} pos={rentDelta >= 0} />
      </div>

      {/* 供需录入 + 供需对比图 */}
      <div className="grid gap-[18px] mb-6" style={{ gridTemplateColumns: "1fr 1.2fr" }}>
        <section className="rounded-[18px] p-6" style={card}>
          <H>供需 / 租金录入</H>
          <div className="grid gap-3" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <Field label="供给量（万㎡）"><input style={input} type="number" value={st.supply} onChange={(e) => patch({ supply: num(e.target.value) })} /></Field>
            <Field label="需求量（万㎡）"><input style={input} type="number" value={st.demand} onChange={(e) => patch({ demand: num(e.target.value) })} /></Field>
            <Field label="空置率（%）"><input style={input} type="number" value={st.vacancy} onChange={(e) => patch({ vacancy: num(e.target.value) })} /></Field>
            <Field label="当前租金（元/㎡/月）"><input style={input} type="number" value={st.rentLevel} onChange={(e) => patch({ rentLevel: num(e.target.value) })} /></Field>
          </div>
        </section>
        <section className="rounded-[18px] p-6" style={card}>
          <H>供给 vs 需求</H>
          <CompareBars
            items={[
              { label: "供给量", value: st.supply, color: "#2e75b6" },
              { label: "需求量", value: st.demand, color: "#1f7a4d" },
            ]}
            unit="万㎡"
          />
        </section>
      </div>

      {/* 租金 / 价格走势 */}
      <section className="rounded-[18px] p-6 mb-6" style={card}>
        <div className="flex items-center justify-between mb-1">
          <H>租金 / 价格走势（时间序列）</H>
          <button onClick={() => patch({ trend: [...st.trend, { period: `期${st.trend.length + 1}`, rent: 0, price: 0 }] })}
            className="no-print" style={addBtn}>+ 加一期</button>
        </div>
        <LineChart series={st.trend} />
        <div className="overflow-x-auto thin-scroll mt-4">
          <table style={tbl}>
            <thead><tr style={thr}><th style={th}>期间</th><th style={th}>租金（元/㎡/月）</th><th style={th}>单价（元/㎡）</th><th style={th} /></tr></thead>
            <tbody>
              {st.trend.map((p, i) => (
                <tr key={i} style={trow}>
                  <td style={td}><input style={cellInput} value={p.period} onChange={(e) => editTrend(i, { period: e.target.value })} /></td>
                  <td style={td}><input style={cellInput} type="number" value={p.rent} onChange={(e) => editTrend(i, { rent: num(e.target.value) })} /></td>
                  <td style={td}><input style={cellInput} type="number" value={p.price} onChange={(e) => editTrend(i, { price: num(e.target.value) })} /></td>
                  <td style={{ ...td, textAlign: "right" }}><DelBtn onClick={() => patch({ trend: st.trend.filter((_, k) => k !== i) })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 竞争对手 + 租户需求 */}
      <div className="grid gap-[18px] mb-6" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <section className="rounded-[18px] p-6" style={card}>
          <div className="flex items-center justify-between mb-1"><H>主要竞争对手</H>
            <button onClick={() => patch({ competitors: [...st.competitors, { name: "", share: 0, note: "" }] })} className="no-print" style={addBtn}>+ 添加</button></div>
          <table style={tbl}>
            <thead><tr style={thr}><th style={th}>名称</th><th style={th}>份额%</th><th style={th}>备注</th><th style={th} /></tr></thead>
            <tbody>
              {st.competitors.map((c, i) => (
                <tr key={i} style={trow}>
                  <td style={td}><input style={cellInput} value={c.name} onChange={(e) => editComp(i, { name: e.target.value })} /></td>
                  <td style={td}><input style={{ ...cellInput, width: 64 }} type="number" value={c.share} onChange={(e) => editComp(i, { share: num(e.target.value) })} /></td>
                  <td style={td}><input style={cellInput} value={c.note} onChange={(e) => editComp(i, { note: e.target.value })} /></td>
                  <td style={{ ...td, textAlign: "right" }}><DelBtn onClick={() => patch({ competitors: st.competitors.filter((_, k) => k !== i) })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3"><CompareBars items={st.competitors.map((c) => ({ label: c.name || "—", value: c.share, color: "#2e5a9e" }))} unit="%" /></div>
        </section>

        <section className="rounded-[18px] p-6" style={card}>
          <div className="flex items-center justify-between mb-1"><H>主要租户及需求</H>
            <button onClick={() => patch({ tenants: [...st.tenants, { name: "", demand: 0, industry: "" }] })} className="no-print" style={addBtn}>+ 添加</button></div>
          <table style={tbl}>
            <thead><tr style={thr}><th style={th}>租户</th><th style={th}>需求(㎡)</th><th style={th}>行业</th><th style={th} /></tr></thead>
            <tbody>
              {st.tenants.map((t, i) => (
                <tr key={i} style={trow}>
                  <td style={td}><input style={cellInput} value={t.name} onChange={(e) => editTenant(i, { name: e.target.value })} /></td>
                  <td style={td}><input style={{ ...cellInput, width: 84 }} type="number" value={t.demand} onChange={(e) => editTenant(i, { demand: num(e.target.value) })} /></td>
                  <td style={td}><input style={cellInput} value={t.industry} onChange={(e) => editTenant(i, { industry: e.target.value })} /></td>
                  <td style={{ ...td, textAlign: "right" }}><DelBtn onClick={() => patch({ tenants: st.tenants.filter((_, k) => k !== i) })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      {/* 土地成交 + 成熟项目交易 */}
      <div className="grid gap-[18px]" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <DealTable title="土地成交数据" rows={st.landDeals}
          onAdd={() => patch({ landDeals: [...st.landDeals, { name: "", area: 0, price: 0 }] })}
          onEdit={(i, p) => patch({ landDeals: st.landDeals.map((r, k) => (k === i ? { ...r, ...p } : r)) })}
          onDel={(i) => patch({ landDeals: st.landDeals.filter((_, k) => k !== i) })} />
        <DealTable title="成熟项目交易数据" rows={st.matureDeals}
          onAdd={() => patch({ matureDeals: [...st.matureDeals, { name: "", area: 0, price: 0 }] })}
          onEdit={(i, p) => patch({ matureDeals: st.matureDeals.map((r, k) => (k === i ? { ...r, ...p } : r)) })}
          onDel={(i) => patch({ matureDeals: st.matureDeals.filter((_, k) => k !== i) })} />
      </div>
    </div>
  );

  function editTrend(i: number, p: Partial<TrendPoint>) { patch({ trend: st.trend.map((r, k) => (k === i ? { ...r, ...p } : r)) }); }
  function editComp(i: number, p: Partial<Competitor>) { patch({ competitors: st.competitors.map((r, k) => (k === i ? { ...r, ...p } : r)) }); }
  function editTenant(i: number, p: Partial<Tenant>) { patch({ tenants: st.tenants.map((r, k) => (k === i ? { ...r, ...p } : r)) }); }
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

/** 水平比较条（供给/需求、竞品份额）。 */
function CompareBars({ items, unit }: { items: { label: string; value: number; color: string }[]; unit: string }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="flex flex-col gap-2.5">
      {items.map((it, i) => (
        <div key={i}>
          <div className="flex justify-between mb-1" style={{ fontSize: 12, color: "var(--muted)" }}>
            <span>{it.label}</span><span className="num">{it.value.toLocaleString()} {unit}</span>
          </div>
          <div style={{ height: 16, borderRadius: 6, background: "#f0f3f8", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${Math.max(2, (it.value / max) * 100)}%`, background: it.color, borderRadius: 6 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 租金 / 价格双折线（SVG）。 */
function LineChart({ series }: { series: TrendPoint[] }) {
  if (series.length === 0) return <p style={{ color: "var(--muted)", fontSize: 13 }}>暂无数据。</p>;
  const W = 820, H = 220, padL = 40, padR = 44, padB = 26, padT = 14;
  const innerW = W - padL - padR, innerH = H - padB - padT;
  const rents = series.map((s) => s.rent), prices = series.map((s) => s.price);
  const rMax = Math.max(...rents, 1), pMax = Math.max(...prices, 1);
  const x = (i: number) => padL + (series.length === 1 ? innerW / 2 : (innerW * i) / (series.length - 1));
  const yR = (v: number) => padT + innerH * (1 - v / rMax);
  const yP = (v: number) => padT + innerH * (1 - v / pMax);
  const rentPts = series.map((s, i) => `${x(i)},${yR(s.rent)}`).join(" ");
  const pricePts = series.map((s, i) => `${x(i)},${yP(s.price)}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full block" style={{ maxHeight: 240 }}>
        {[0, 0.5, 1].map((t) => (<line key={t} x1={padL} y1={padT + innerH * t} x2={W - padR} y2={padT + innerH * t} stroke="#e4e9f1" strokeWidth={1} />))}
        <polyline points={pricePts} fill="none" stroke="#c79a3a" strokeWidth={2} strokeDasharray="5 4" />
        {series.map((s, i) => (<circle key={`p${i}`} cx={x(i)} cy={yP(s.price)} r={2.6} fill="#c79a3a" />))}
        <polyline points={rentPts} fill="none" stroke="#2e75b6" strokeWidth={2.4} />
        {series.map((s, i) => (<circle key={`r${i}`} cx={x(i)} cy={yR(s.rent)} r={2.8} fill="#2e75b6" />))}
        {series.map((s, i) => (<text key={`t${i}`} x={x(i)} y={H - 8} fontSize={10.5} fill="#8a96aa" textAnchor="middle">{s.period}</text>))}
      </svg>
      <div className="flex gap-4 pt-1" style={{ color: "var(--muted)", fontSize: 11.5 }}>
        <span className="flex items-center gap-1.5"><i className="inline-block rounded-sm" style={{ width: 11, height: 11, background: "#2e75b6" }} /> 租金（元/㎡/月）</span>
        <span className="flex items-center gap-1.5"><i className="inline-block rounded-sm" style={{ width: 11, height: 11, background: "#c79a3a" }} /> 单价（元/㎡）</span>
      </div>
    </div>
  );
}

function DealTable({ title, rows, onAdd, onEdit, onDel }: {
  title: string; rows: DealRow[];
  onAdd: () => void; onEdit: (i: number, p: Partial<DealRow>) => void; onDel: (i: number) => void;
}) {
  return (
    <section className="rounded-[18px] p-6" style={card}>
      <div className="flex items-center justify-between mb-1"><H>{title}</H>
        <button onClick={onAdd} className="no-print" style={addBtn}>+ 添加</button></div>
      <table style={tbl}>
        <thead><tr style={thr}><th style={th}>名称</th><th style={th}>面积(㎡)</th><th style={th}>总价(万元)</th><th style={th} /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} style={trow}>
              <td style={td}><input style={cellInput} value={r.name} onChange={(e) => onEdit(i, { name: e.target.value })} /></td>
              <td style={td}><input style={{ ...cellInput, width: 90 }} type="number" value={r.area} onChange={(e) => onEdit(i, { area: num(e.target.value) })} /></td>
              <td style={td}><input style={{ ...cellInput, width: 90 }} type="number" value={r.price} onChange={(e) => onEdit(i, { price: num(e.target.value) })} /></td>
              <td style={{ ...td, textAlign: "right" }}><DelBtn onClick={() => onDel(i)} /></td>
            </tr>
          ))}
          {rows.length === 0 && (<tr><td colSpan={4} style={{ padding: "14px 10px", color: "var(--muted)", fontSize: 13 }}>暂无记录。</td></tr>)}
        </tbody>
      </table>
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
