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

  const W = 760;
  const H = 240;
  const padL = 8;
  const padB = 28;
  const padT = 12;
  const innerW = W - padL * 2;
  const innerH = H - padB - padT;
  const allVals = [...vals, ...cum, 0];
  const max = Math.max(...allVals);
  const min = Math.min(...allVals);
  const range = max - min || 1;
  const y = (v: number) => padT + innerH * (1 - (v - min) / range);
  const bw = innerW / vals.length;
  const zeroY = y(0);

  const linePts = cum
    .map((v, i) => `${padL + bw * i + bw / 2},${y(v)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: 260 }}>
      <line x1={padL} y1={zeroY} x2={W - padL} y2={zeroY} stroke="#cdd4e0" strokeWidth={1} />
      {vals.map((v, i) => {
        const top = v >= 0 ? y(v) : zeroY;
        const h = Math.abs(y(v) - zeroY);
        return (
          <rect
            key={i}
            x={padL + bw * i + bw * 0.18}
            y={top}
            width={bw * 0.64}
            height={Math.max(0.5, h)}
            fill={v >= 0 ? "#2b6cb0" : "#b23a48"}
            opacity={0.85}
          />
        );
      })}
      <polyline points={linePts} fill="none" stroke="#1f3864" strokeWidth={2} />
      {cum.map((v, i) => (
        <circle key={i} cx={padL + bw * i + bw / 2} cy={y(v)} r={2} fill="#1f3864" />
      ))}
    </svg>
  );
}

/** 敏感性热力图（彩色表格）。 */
export function Heatmap({ grid, currency }: { grid: SensitivityGrid; currency: string }) {
  const flat = grid.values.flat().filter(Number.isFinite);
  const min = Math.min(...flat);
  const max = Math.max(...flat);
  const range = max - min || 1;
  const color = (v: number) => {
    const t = (v - min) / range; // 0..1
    // 浅灰 → 主蓝
    const r = Math.round(244 + (31 - 244) * t);
    const g = Math.round(246 + (56 - 246) * t);
    const b = Math.round(249 + (100 - 249) * t);
    return `rgb(${r},${g},${b})`;
  };
  const cellFmt = (v: number) =>
    grid.metric === "irr" ? formatValue(v, "pct") : formatValue(v, "x");

  return (
    <div className="overflow-x-auto">
      <table className="border-collapse text-xs tabular">
        <thead>
          <tr>
            <th
              className="p-2 text-left font-medium sticky left-0 bg-white"
              style={{ color: "var(--muted)" }}
            >
              {grid.rowLabel} ＼ {grid.colLabel}
            </th>
            {grid.cols.map((c, j) => (
              <th key={j} className="p-2 font-medium text-center" style={{ color: "var(--muted)" }}>
                {formatAxis(c, grid.colFormat)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((rowVal, i) => (
            <tr key={i}>
              <td className="p-2 font-medium sticky left-0 bg-white whitespace-nowrap">
                {formatAxis(rowVal, grid.rowFormat)}
              </td>
              {grid.values[i].map((v, j) => {
                const t = (v - min) / range;
                return (
                  <td
                    key={j}
                    className="p-2 text-center whitespace-nowrap"
                    style={{ background: color(v), color: t > 0.55 ? "#fff" : "#0b1220" }}
                  >
                    {cellFmt(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>
        颜色由浅至深 = 指标由低到高（{currency}）
      </div>
    </div>
  );
}

/** 利润瀑布：投资人 vs 开发商分级分配。 */
export function WaterfallChart({
  tiers,
  currency,
}: {
  tiers: WaterfallTier[];
  currency: string;
}) {
  const totals = tiers.map((t) => t.toInvestor + t.toDeveloper);
  const max = Math.max(...totals, 1);
  return (
    <div className="space-y-2">
      {tiers.map((t) => {
        const total = t.toInvestor + t.toDeveloper;
        const invPct = total > 0 ? (t.toInvestor / total) * 100 : 0;
        const widthPct = (total / max) * 100;
        return (
          <div key={t.tier} className="text-xs">
            <div className="flex justify-between mb-0.5" style={{ color: "var(--muted)" }}>
              <span>
                {t.tier} · 门槛 {formatValue(t.hurdle, "pct")} · promote {formatValue(t.promote, "pct")}
              </span>
              <span className="tabular">{formatValue(total, "currency", currency)}</span>
            </div>
            <div className="h-5 rounded bg-gray-100 overflow-hidden" style={{ width: `${Math.max(2, widthPct)}%` }}>
              <div className="h-full flex">
                <div style={{ width: `${invPct}%`, background: "#2b6cb0" }} title="投资人" />
                <div style={{ width: `${100 - invPct}%`, background: "#c79a3a" }} title="开发商" />
              </div>
            </div>
          </div>
        );
      })}
      <div className="flex gap-4 text-[11px] pt-1" style={{ color: "var(--muted)" }}>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ background: "#2b6cb0" }} /> 投资人
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ background: "#c79a3a" }} /> 开发商
        </span>
      </div>
    </div>
  );
}

export { compactCurrency };
