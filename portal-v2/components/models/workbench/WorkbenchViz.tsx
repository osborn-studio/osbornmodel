"use client";

// 右侧结果半区：从 components/ModelWorkbench.tsx 逐字迁移的结果展示（Card/Delta/SkeletonResults +
// hero 指标/次级指标条/现金流/敏感性/瀑布）。GOLDEN RULE：JSX/className/style 逐字保留，数值不变。

import type { ComputeResult, ModelMeta, OutputSpec } from "@/lib/engine/types";
import { formatValue } from "@/lib/format";
import { CashflowChart, Heatmap, WaterfallChart } from "@/components/Charts";
import { WarnIcon } from "@/components/icons";
import { formatDelta, higherIsBetter } from "@/lib/models/workbench/logic";

export function WorkbenchViz({
  model, result, error, baseline, series, setSeries,
}: {
  model: ModelMeta;
  result: ComputeResult | null;
  error: string;
  baseline: Record<string, number> | null;
  series: string;
  setSeries: (key: string) => void;
}) {
  const emphasized = model.outputs.filter((o) => o.emphasis);
  // 头条优先选「杠杆」类指标（避免 unlevered 因子串匹配命中）
  const hero: OutputSpec | undefined =
    emphasized.find((o) => /(^|_)levered/.test(o.key)) ?? emphasized[0];
  const heroCards = emphasized.filter((o) => o.key !== hero?.key);
  const secondary = model.outputs.filter((o) => !o.emphasis);
  const fmt = (key: string, f: OutputSpec["format"]) =>
    result ? formatValue(result.outputs[key], f, model.currency) : "—";

  return (
    <section className="flex flex-col gap-[18px]">
      {error && (
        <div className="rounded-xl p-3 text-sm" style={{ background: "#fdecec", color: "var(--negative)", border: "1px solid #f3c4c4" }}>{error}</div>
      )}

      {!result && !error && <SkeletonResults />}

      {result && (
        <>
          {result.warnings && result.warnings.length > 0 && (
            <div className="flex gap-2.5 rounded-xl p-3.5" style={{ background: "#fff8e9", border: "1px solid #f0e3bd", color: "#6f560f", fontSize: 12.5, lineHeight: 1.55 }}>
              <span className="shrink-0 mt-px"><WarnIcon /></span>
              <div><b>口径提示</b> · {result.warnings.join(" ")}</div>
            </div>
          )}

          {/* Hero KPI + cards */}
          <div className="grid gap-3.5" style={{ gridTemplateColumns: `1.3fr ${heroCards.map(() => "1fr").join(" ") || "1fr"}` }}>
            {hero && (
              <div className="relative overflow-hidden rounded-2xl px-5 py-5" style={{ color: "#eaf2fd", background: "radial-gradient(120% 120% at 90% -20%,rgba(70,130,200,.4),transparent 60%),linear-gradient(135deg,#1f3864,#2e5a9e)", boxShadow: "0 20px 40px -22px rgba(31,56,100,.6)" }}>
                <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px)", backgroundSize: "30px 30px", maskImage: "radial-gradient(100% 80% at 80% 10%,#000,transparent 75%)" }} />
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <small className="block" style={{ fontSize: 11, letterSpacing: ".09em", textTransform: "uppercase", color: "#bcd3f2" }}>{hero.label}</small>
                  {baseline && (
                    <span className="shrink-0 rounded-full" style={{ fontSize: 9.5, letterSpacing: ".08em", textTransform: "uppercase", fontWeight: 600, color: "#dbe8fb", padding: "2px 8px", background: "rgba(255,255,255,.14)", border: "1px solid rgba(255,255,255,.22)" }}>基准</span>
                  )}
                </div>
                <div className="relative z-10 num font-semibold" style={{ fontSize: 44, letterSpacing: "-.02em", marginTop: 4 }}>{fmt(hero.key, hero.format)}</div>
                <div className="relative z-10 flex items-center gap-2.5" style={{ marginTop: 6 }}>
                  <span style={{ color: "#a9c2e6", fontSize: 12 }}>{model.name}</span>
                  {result && baseline && <Delta o={hero} value={result.outputs[hero.key]} base={baseline[hero.key]} currency={model.currency} onHero />}
                </div>
              </div>
            )}
            {heroCards.map((o) => (
              <div key={o.key} className="flex flex-col justify-center rounded-2xl bg-white px-5 py-4" style={{ border: "1px solid var(--border)" }}>
                <small style={{ fontSize: 11, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)" }}>{o.label}</small>
                <div className={`num font-semibold ${o.key.includes("irr") ? "pos" : ""}`} style={{ fontSize: 28, marginTop: 6 }}>{fmt(o.key, o.format)}</div>
                {result && baseline && <div style={{ marginTop: 5 }}><Delta o={o} value={result.outputs[o.key]} base={baseline[o.key]} currency={model.currency} /></div>}
              </div>
            ))}
          </div>

          {/* 次级指标条 */}
          {secondary.length > 0 && (
            <div className="grid rounded-2xl bg-white overflow-hidden" style={{ border: "1px solid var(--border)", gridTemplateColumns: `repeat(${Math.min(secondary.length, 5)},1fr)` }}>
              {secondary.slice(0, 10).map((o, i) => (
                <div key={o.key} className="px-4 py-3" style={{ borderRight: (i + 1) % 5 === 0 ? "none" : "1px solid var(--border-soft)", borderTop: i >= 5 ? "1px solid var(--border-soft)" : "none" }}>
                  <small className="block mb-1.5" style={{ fontSize: 10.5, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--muted)" }}>{o.label}</small>
                  <b className="num" style={{ fontSize: 16 }}>{fmt(o.key, o.format)}</b>
                </div>
              ))}
            </div>
          )}

          {/* 现金流 */}
          <Card title="现金流" right={
            <div className="flex gap-0.5 rounded-lg p-0.5 flex-wrap" style={{ background: "#eef2f8" }}>
              {result.cashflowSeries.map((s) => (
                <button key={s.key} onClick={() => setSeries(s.key)} className="rounded-md transition" style={{ padding: "5px 10px", fontSize: 11.5, border: 0, cursor: "pointer", background: series === s.key ? "#fff" : "transparent", color: series === s.key ? "var(--navy)" : "var(--muted)", fontWeight: series === s.key ? 600 : 400, boxShadow: series === s.key ? "0 1px 2px rgba(0,0,0,.06)" : "none" }}>{s.label}</button>
              ))}
            </div>
          }>
            {series && <CashflowChart rows={result.cashflow} series={series} />}
            <div className="max-h-[210px] overflow-auto thin-scroll mt-3.5" style={{ borderTop: "1px solid var(--border-soft)" }}>
              <table className="w-full" style={{ fontSize: 11.5, borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th className="text-left sticky top-0 bg-white" style={{ color: "var(--soft)", fontWeight: 500, padding: "8px 10px", borderBottom: "1px solid var(--border)" }}>期间</th>
                    {result.cashflowSeries.map((s) => (
                      <th key={s.key} className="text-right sticky top-0 bg-white" style={{ color: "var(--soft)", fontWeight: 500, padding: "8px 10px", borderBottom: "1px solid var(--border)" }}>{s.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.cashflow.map((row, i) => (
                    <tr key={i}>
                      <td style={{ padding: "7px 10px", borderBottom: "1px solid var(--border-soft)", color: "#3a4860" }}>{String(row.date)}{row.label ? ` · ${row.label}` : ""}</td>
                      {result.cashflowSeries.map((s) => {
                        const v = Number(row[s.key] ?? 0);
                        return <td key={s.key} className="num text-right" style={{ padding: "7px 10px", borderBottom: "1px solid var(--border-soft)", color: v < 0 ? "var(--negative)" : undefined }}>{formatValue(v, "currency", model.currency)}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* 敏感性 */}
          {result.sensitivity.length > 0 && (
            <div className="grid gap-[18px]" style={{ gridTemplateColumns: result.sensitivity.length > 1 ? "1fr 1fr" : "1fr" }}>
              {result.sensitivity.map((g) => (
                <Card key={g.title} title={g.title.split("：")[0]} right={<span style={{ fontSize: 11, color: "var(--soft)" }}>{g.title.split("：")[1] ?? ""}</span>}>
                  <Heatmap grid={g} currency={model.currency} />
                </Card>
              ))}
            </div>
          )}

          {/* 瀑布 */}
          {result.waterfall.length > 0 && (
            <Card title="利润瀑布 · 欧式" right={<span style={{ fontSize: 11, color: "var(--soft)" }}>{model.id === "logistics-dev-core" ? "基金 vs 运营方" : "投资人 vs 开发商"}</span>}>
              <WaterfallChart tiers={result.waterfall} currency={model.currency} labels={model.id === "logistics-dev-core" ? ["基金", "运营方"] : ["投资人", "开发商"]} />
            </Card>
          )}
        </>
      )}
    </section>
  );
}

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-white p-[18px]" style={{ border: "1px solid var(--border)" }}>
      <div className="flex items-center justify-between mb-3.5">
        <b className="text-sm">{title}</b>
        {right}
      </div>
      {children}
    </div>
  );
}

/** 单个指标 vs 基准的 Δ 徽标:格式感知 + 利好/利空着色 */
function Delta({ o, value, base, currency, onHero }: { o: OutputSpec; value: number; base: number; currency: string; onHero?: boolean }) {
  if (!Number.isFinite(value) || !Number.isFinite(base)) return null;
  const delta = value - base;
  const eps = o.format === "currency" || o.format === "number" ? 0.5 : 1e-6;
  if (Math.abs(delta) <= eps) {
    return (
      <span className="num" style={{ fontSize: onHero ? 12 : 11.5, fontWeight: 600, color: onHero ? "#9fb6da" : "var(--soft)" }}>
        ±0 <span style={{ fontWeight: 400, opacity: .8 }}>持平基准</span>
      </span>
    );
  }
  const favorable = delta > 0 ? higherIsBetter(o.key) : !higherIsBetter(o.key);
  // 头条在深色底上需要更亮的红/绿
  const color = favorable ? (onHero ? "#7fe3b0" : "var(--positive)") : (onHero ? "#ff9da3" : "var(--negative)");
  return (
    <span className="num" style={{ fontSize: onHero ? 12 : 11.5, fontWeight: 600, color, letterSpacing: ".01em", whiteSpace: "nowrap" }}>
      {formatDelta(delta, o.format, currency)}
      <span style={{ fontWeight: 400, opacity: .72 }}> vs 基准</span>
    </span>
  );
}

function SkeletonResults() {
  return (
    <div className="flex flex-col gap-[18px] animate-pulse">
      <div className="grid gap-3.5" style={{ gridTemplateColumns: "1.3fr 1fr 1fr" }}>
        <div className="rounded-2xl" style={{ height: 132, background: "#e9edf4" }} />
        <div className="rounded-2xl" style={{ height: 132, background: "#eef2f8" }} />
        <div className="rounded-2xl" style={{ height: 132, background: "#eef2f8" }} />
      </div>
      <div className="rounded-2xl" style={{ height: 56, background: "#eef2f8" }} />
      <div className="rounded-2xl" style={{ height: 280, background: "#eef2f8" }} />
    </div>
  );
}
