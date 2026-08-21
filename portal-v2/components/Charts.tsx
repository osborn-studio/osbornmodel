"use client";

import type { SensitivityGrid, WaterfallTier } from "@/lib/engine/types";
import { compactCurrency, formatAxis, formatValue } from "@/lib/format";

/** 现金流柱状 + 累计折线（SVG）。 */
export function CashflowChart({
  rows,
  series,
}: {
  rows: Array<Record<string, number | string | undefined>>;
  series: string;
}) {
  const vals = rows.map((r) => Number(r[series] ?? 0));
  if (vals.length === 0) return null;
  const cum: number[] = [];
  vals.reduce((acc, v, i) => (cum[i] = acc + v), 0);

  const W = 820;
  const H = 230;
  const padL = 10;
  const padB = 26;
  const padT = 14;
  const innerW = W - padL * 2;
  const innerH = H - padB - padT;
  const allVals = [...vals, ...cum, 0];
  const max = Math.max(...allVals);
  const min = Math.min(...allVals);
  const range = max - min || 1;
  const y = (v: number) => padT + innerH * (1 - (v - min) / range);
  const bw = innerW / vals.length;
  const zeroY = y(0);
  const linePts = cum.map((v, i) => `${padL + bw * i + bw / 2},${y(v)}`).join(" ");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full block" style={{ maxHeight: 250 }}>
      <defs>
        <linearGradient id="cfbar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2e75b6" />
          <stop offset="100%" stopColor="#2e5a9e" />
        </linearGradient>
      </defs>
      <line x1={padL} y1={zeroY} x2={W - padL} y2={zeroY} stroke="#e4e9f1" strokeWidth={1} />
      {vals.map((v, i) => {
        const top = v >= 0 ? y(v) : zeroY;
        const h = Math.abs(y(v) - zeroY);
        return (
          <rect
            key={i}
            x={padL + bw * i + bw * 0.2}
            y={top}
            width={bw * 0.6}
            height={Math.max(0.6, h)}
            rx={2}
            fill={v >= 0 ? "url(#cfbar)" : "#b23a48"}
            opacity={v >= 0 ? 0.92 : 0.82}
          />
        );
      })}
      <polyline points={linePts} fill="none" stroke="#1f3864" strokeWidth={2.2} />
      {cum.map((v, i) => (
        <circle key={i} cx={padL + bw * i + bw / 2} cy={y(v)} r={2.4} fill="#1f3864" />
      ))}
    </svg>
  );
}

/** 双向色阶：低→淡红，中→浅蓝，高→主蓝。 */
function lerp(a: number, b: number, t: number) {
  return Math.round(a + (b - a) * t);
}
function heatColor(t: number): { bg: string; light: boolean } {
  // 0 红, 0.5 浅蓝, 1 深蓝
  if (t < 0.5) {
    const k = t / 0.5;
    return {
      bg: `rgb(${lerp(246, 234, k)},${lerp(211, 242, k)},${lerp(203, 251, k)})`,
      light: false,
    };
  }
  const k = (t - 0.5) / 0.5;
  return {
    bg: `rgb(${lerp(220, 46, k)},${lerp(235, 117, k)},${lerp(249, 182, k)})`,
    light: k > 0.45,
  };
}

/** 敏感性热力图（彩色表格）。共享组件：经本地运行时判别容纳 Core 的可空格点
 * （WACC ≤ g 无有效解 → null →「无效」格），不改共享 SensitivityGrid 类型面。 */
export function Heatmap({ grid, currency }: { grid: SensitivityGrid; currency: string }) {
  const values = grid.values as (number | null)[][];
  const flat = values.flat().filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const min = Math.min(...flat);
  const max = Math.max(...flat);
  const range = max - min || 1;
  const cellFmt = (v: number) => (grid.metric === "irr" ? formatValue(v, "pct") : formatValue(v, "x"));

  return (
    <div className="overflow-x-auto thin-scroll">
      <table style={{ borderCollapse: "separate", borderSpacing: 3, width: "100%", fontSize: 11.5 }}>
        <thead>
          <tr>
            <th style={{ fontWeight: 500, color: "var(--soft)", fontSize: 10.5, padding: 3 }} />
            {grid.cols.map((c, j) => (
              <th key={j} style={{ fontWeight: 500, color: "var(--soft)", fontSize: 10.5, padding: 3, textAlign: "center" }}>
                {formatAxis(c, grid.colFormat)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((rowVal, i) => (
            <tr key={i}>
              <td className="num" style={{ color: "#3a4860", fontWeight: 500, textAlign: "right", paddingRight: 6, whiteSpace: "nowrap" }}>
                {formatAxis(rowVal, grid.rowFormat)}
              </td>
              {values[i].map((v, j) => {
                if (v === null) {
                  return (
                    <td key={j} className="num" style={{ background: "#f1f2f5", color: "var(--soft)", textAlign: "center", borderRadius: 6, padding: "7px 4px", fontWeight: 500, whiteSpace: "nowrap" }}>
                      无效
                    </td>
                  );
                }
                const { bg, light } = heatColor((v - min) / range);
                return (
                  <td key={j} className="num" style={{ background: bg, color: light ? "#fff" : "#0f2a44", textAlign: "center", borderRadius: 6, padding: "7px 4px", fontWeight: 500, whiteSpace: "nowrap" }}>
                    {cellFmt(v)}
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
        <span style={{ marginLeft: "auto" }}>{grid.rowLabel} × {grid.colLabel} · {currency}</span>
      </div>
    </div>
  );
}

/** 利润瀑布：两方分级分配。 */
export function WaterfallChart({
  tiers,
  currency,
  labels = ["投资人", "开发商"],
}: {
  tiers: WaterfallTier[];
  currency: string;
  labels?: [string, string];
}) {
  const totals = tiers.map((t) => t.toInvestor + t.toDeveloper);
  const max = Math.max(...totals, 1);
  return (
    <div className="flex flex-col gap-[11px]">
      {tiers.map((t) => {
        const total = t.toInvestor + t.toDeveloper;
        const invPct = total > 0 ? (t.toInvestor / total) * 100 : 0;
        const widthPct = (total / max) * 100;
        const empty = total < 1;
        return (
          <div key={t.tier} style={{ opacity: empty ? 0.5 : 1 }}>
            <div className="flex justify-between mb-1.5" style={{ color: "var(--muted)", fontSize: 11 }}>
              <span>{t.tier} · 门槛 {formatValue(t.hurdle, "pct")} · promote {formatValue(t.promote, "pct")}{empty ? " · 未触发" : ""}</span>
              <span className="num">{formatValue(total, "currency", currency)}</span>
            </div>
            <div style={{ height: 20, borderRadius: 6, background: "#f0f3f8", overflow: "hidden", width: `${Math.max(2, widthPct)}%` }}>
              <div className="h-full flex">
                <div style={{ width: `${invPct}%`, background: "linear-gradient(90deg,#2e5a9e,#2e75b6)" }} title={labels[0]} />
                <div style={{ width: `${100 - invPct}%`, background: "linear-gradient(90deg,#c79a3a,#b8860b)" }} title={labels[1]} />
              </div>
            </div>
          </div>
        );
      })}
      <div className="flex gap-4 pt-1" style={{ color: "var(--muted)", fontSize: 11 }}>
        <span className="flex items-center gap-1.5"><i className="inline-block rounded-sm" style={{ width: 11, height: 11, background: "#2e6cb0" }} /> {labels[0]}</span>
        <span className="flex items-center gap-1.5"><i className="inline-block rounded-sm" style={{ width: 11, height: 11, background: "#b8860b" }} /> {labels[1]}</span>
      </div>
    </div>
  );
}

export { compactCurrency };
