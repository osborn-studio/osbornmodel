"use client";

import { useEffect, useMemo, useState } from "react";
import type { ComputeResult, InputField, ModelMeta, OutputSpec } from "@/lib/engine/types";
import { formatValue } from "@/lib/format";
import { CashflowChart, Heatmap, WaterfallChart } from "./Charts";
import { Recalc, WarnIcon, Chevron } from "./icons";

type Vals = Record<string, number | string>;

function initialValues(inputs: InputField[]): Vals {
  const v: Vals = {};
  for (const f of inputs) v[f.key] = f.default;
  return v;
}

export default function ModelWorkbench({ model }: { model: ModelMeta }) {
  const [vals, setVals] = useState<Vals>(() => initialValues(model.inputs));
  const [result, setResult] = useState<ComputeResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [series, setSeries] = useState<string>("");

  const groups = useMemo(() => {
    const map = new Map<string, InputField[]>();
    for (const f of model.inputs) {
      if (!map.has(f.group)) map.set(f.group, []);
      map.get(f.group)!.push(f);
    }
    return [...map.entries()];
  }, [model.inputs]);

  async function run(current: Vals) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/models/${model.id}/compute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputs: current }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.details ? data.details.join("；") : data.error || "计算失败");
        return;
      }
      setResult(data.result as ComputeResult);
      if (!series && data.result.cashflowSeries?.length) {
        setSeries(data.result.cashflowSeries[data.result.cashflowSeries.length - 1].key);
      }
    } catch {
      setError("网络错误");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    run(initialValues(model.inputs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.id]);

  function visible(f: InputField): boolean {
    if (!f.dependsOn) return true;
    return String(vals[f.dependsOn]) === f.dependsValue;
  }

  function setField(f: InputField, raw: string) {
    setVals((prev) => {
      let val: number | string = raw;
      if (f.type === "percent") val = raw === "" ? 0 : parseFloat(raw) / 100;
      else if (f.type !== "date" && f.type !== "select") val = raw === "" ? 0 : parseFloat(raw);
      return { ...prev, [f.key]: val };
    });
  }

  const emphasized = model.outputs.filter((o) => o.emphasis);
  // 头条优先选「杠杆」类指标（避免 unlevered 因子串匹配命中）
  const hero: OutputSpec | undefined =
    emphasized.find((o) => /(^|_)levered/.test(o.key)) ?? emphasized[0];
  const heroCards = emphasized.filter((o) => o.key !== hero?.key);
  const secondary = model.outputs.filter((o) => !o.emphasis);
  const fmt = (key: string, f: OutputSpec["format"]) =>
    result ? formatValue(result.outputs[key], f, model.currency) : "—";

  return (
    <div className="grid gap-5 lg:grid-cols-[340px_1fr] items-start">
      {/* 输入面板 */}
      <aside className="rounded-2xl bg-white overflow-hidden lg:sticky lg:top-[70px]" style={{ border: "1px solid var(--border)" }}>
        <div className="flex items-center justify-between px-4 py-3.5" style={{ borderBottom: "1px solid var(--border)" }}>
          <b className="text-sm">输入与假设</b>
          <button onClick={() => run(vals)} disabled={loading}
            className="flex items-center gap-2 text-white text-[13px] font-semibold rounded-[10px] disabled:opacity-60 active:translate-y-px active:scale-[.99] transition"
            style={{ padding: "8px 14px", background: "linear-gradient(135deg,var(--navy),var(--navy2))", boxShadow: "0 8px 18px -9px rgba(46,90,158,.8), inset 0 1px 0 rgba(255,255,255,.2)" }}>
            <Recalc /> {loading ? "测算中" : "重算"}
          </button>
        </div>
        <div className="max-h-[calc(100dvh-160px)] overflow-auto thin-scroll">
          {groups.map(([group, fields], gi) => (
            <details key={group} open={gi < 2} style={{ borderBottom: "1px solid var(--border-soft)" }}>
              <summary className="flex items-center justify-between cursor-pointer select-none px-4 py-3 font-semibold" style={{ color: "var(--navy)", fontSize: 12.5 }}>
                {group}
                <span className="cv transition-transform" style={{ color: "var(--soft)" }}><Chevron /></span>
              </summary>
              <div className="grid grid-cols-2 gap-2.5 px-4 pt-1 pb-4">
                {fields.filter(visible).map((f) => (
                  <Field key={f.key} f={f} vals={vals} onChange={setField} />
                ))}
              </div>
            </details>
          ))}
        </div>
      </aside>

      {/* 结果 */}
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
                  <small className="relative z-10 block" style={{ fontSize: 11, letterSpacing: ".09em", textTransform: "uppercase", color: "#bcd3f2" }}>{hero.label}</small>
                  <div className="relative z-10 num font-semibold" style={{ fontSize: 44, letterSpacing: "-.02em", marginTop: 4 }}>{fmt(hero.key, hero.format)}</div>
                  <div className="relative z-10" style={{ color: "#a9c2e6", fontSize: 12, marginTop: 6 }}>{model.name}</div>
                </div>
              )}
              {heroCards.map((o) => (
                <div key={o.key} className="flex flex-col justify-center rounded-2xl bg-white px-5 py-4" style={{ border: "1px solid var(--border)" }}>
                  <small style={{ fontSize: 11, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)" }}>{o.label}</small>
                  <div className={`num font-semibold ${o.key.includes("irr") ? "pos" : ""}`} style={{ fontSize: 28, marginTop: 6 }}>{fmt(o.key, o.format)}</div>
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
    </div>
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

function Field({ f, vals, onChange }: { f: InputField; vals: Vals; onChange: (f: InputField, raw: string) => void }) {
  const isToggleSelect = f.type === "select" && (f.options?.length ?? 0) === 2;
  if (f.type === "select" && !isToggleSelect) {
    return (
      <label className="flex flex-col gap-1.5" style={{ gridColumn: "1 / -1" }}>
        <span style={{ fontSize: 11, color: "var(--muted)" }} title={f.help}>{f.label}</span>
        <select value={String(vals[f.key])} onChange={(e) => onChange(f, e.target.value)} className="rounded-lg outline-none" style={{ background: "#f7f9fc", border: "1px solid var(--border)", padding: "8px 9px", fontSize: 12.5 }}>
          {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    );
  }
  if (isToggleSelect) {
    const opts = f.options!;
    const on = String(vals[f.key]) === opts[1].value;
    return (
      <div className="flex items-center justify-between rounded-[9px]" style={{ gridColumn: "1 / -1", background: "#f7f9fc", border: "1px solid var(--border)", padding: "9px 11px" }}>
        <span style={{ fontSize: 12, color: "#3a4860" }} title={f.help}>{f.label}</span>
        <button type="button" role="switch" aria-checked={on} aria-label={f.label} onClick={() => onChange(f, on ? opts[0].value : opts[1].value)} className="relative transition" style={{ width: 38, height: 22, borderRadius: 999, border: 0, cursor: "pointer", background: on ? "var(--navy)" : "#cdd7e6" }}>
          <i className="absolute block bg-white" style={{ top: 2, left: 2, width: 18, height: 18, borderRadius: "50%", boxShadow: "0 1px 3px rgba(0,0,0,.2)", transform: on ? "translateX(16px)" : "none", transition: "transform .2s" }} />
        </button>
      </div>
    );
  }
  return (
    <label className="flex flex-col gap-1.5">
      <span style={{ fontSize: 11, color: "var(--muted)" }} title={f.help}>{f.label}{f.type === "percent" ? " (%)" : ""}</span>
      <div className="flex items-center gap-1.5 rounded-lg" style={{ background: "#f7f9fc", border: "1px solid var(--border)", padding: "7px 9px" }}>
        <input
          type={f.type === "date" ? "text" : "number"}
          value={f.type === "percent" ? String(Math.round((Number(vals[f.key]) || 0) * 1000) / 10) : String(vals[f.key] ?? "")}
          step={f.type === "percent" ? 0.1 : "any"}
          onChange={(e) => onChange(f, e.target.value)}
          className="num w-full bg-transparent outline-none" style={{ border: 0, fontSize: 12.5, color: "var(--ink)" }}
        />
        {f.unit && <span style={{ fontSize: 10.5, color: "var(--soft)", whiteSpace: "nowrap" }}>{f.unit}</span>}
      </div>
    </label>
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
