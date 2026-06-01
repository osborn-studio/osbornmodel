"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  ComputeResult,
  InputField,
  ModelMeta,
} from "@/lib/engine/types";
import { formatValue } from "@/lib/format";
import { CashflowChart, Heatmap, WaterfallChart } from "./Charts";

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
        const last = data.result.cashflowSeries[data.result.cashflowSeries.length - 1];
        setSeries(last.key);
      }
    } catch {
      setError("网络错误");
    } finally {
      setLoading(false);
    }
  }

  // 首次加载用默认值自动测算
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
  const secondary = model.outputs.filter((o) => !o.emphasis);

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      {/* 左：输入表单 */}
      <aside className="space-y-4">
        <div
          className="rounded-xl bg-white p-4 shadow-sm"
          style={{ border: "1px solid var(--border)" }}
        >
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold">输入与假设</h2>
            <button
              onClick={() => run(vals)}
              disabled={loading}
              className="rounded-lg px-3 py-1.5 text-sm text-white disabled:opacity-60"
              style={{ background: "var(--primary)" }}
            >
              {loading ? "测算中…" : "重算"}
            </button>
          </div>
          {groups.map(([group, fields]) => (
            <details key={group} open className="mb-2 group">
              <summary className="cursor-pointer text-sm font-medium py-1.5 select-none" style={{ color: "var(--primary)" }}>
                {group}
              </summary>
              <div className="grid grid-cols-2 gap-2 py-2">
                {fields.filter(visible).map((f) => (
                  <label key={f.key} className="text-xs">
                    <span className="block mb-1" style={{ color: "var(--muted)" }} title={f.help}>
                      {f.label}
                      {f.unit ? ` (${f.unit})` : ""}
                      {f.type === "percent" ? " (%)" : ""}
                    </span>
                    {f.type === "select" ? (
                      <select
                        value={String(vals[f.key])}
                        onChange={(e) => setField(f, e.target.value)}
                        className="w-full rounded-md px-2 py-1.5 bg-white"
                        style={{ border: "1px solid var(--border)" }}
                      >
                        {(f.options ?? []).map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={f.type === "date" ? "text" : "number"}
                        value={
                          f.type === "percent"
                            ? String(Math.round((Number(vals[f.key]) || 0) * 1000) / 10)
                            : String(vals[f.key] ?? "")
                        }
                        step={f.type === "percent" ? 0.1 : "any"}
                        onChange={(e) => setField(f, e.target.value)}
                        className="w-full rounded-md px-2 py-1.5 tabular"
                        style={{ border: "1px solid var(--border)" }}
                      />
                    )}
                  </label>
                ))}
              </div>
            </details>
          ))}
        </div>
      </aside>

      {/* 右：结果区 */}
      <section className="space-y-5">
        {error && (
          <div
            className="rounded-lg p-3 text-sm"
            style={{ background: "#fdecec", color: "var(--negative)", border: "1px solid #f3c4c4" }}
          >
            {error}
          </div>
        )}

        {result && (
          <>
            {/* KPI 卡 */}
            <div className="grid gap-3 sm:grid-cols-3">
              {emphasized.map((o) => (
                <div
                  key={o.key}
                  className="rounded-xl bg-white p-4 shadow-sm"
                  style={{ border: "1px solid var(--border)" }}
                >
                  <div className="text-xs" style={{ color: "var(--muted)" }}>
                    {o.label}
                  </div>
                  <div className="mt-1 text-2xl font-semibold tabular" style={{ color: "var(--primary)" }}>
                    {formatValue(result.outputs[o.key], o.format, model.currency)}
                  </div>
                </div>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              {secondary.map((o) => (
                <div
                  key={o.key}
                  className="rounded-lg bg-white p-3 shadow-sm"
                  style={{ border: "1px solid var(--border)" }}
                >
                  <div className="text-[11px]" style={{ color: "var(--muted)" }}>
                    {o.label}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold tabular">
                    {formatValue(result.outputs[o.key], o.format, model.currency)}
                  </div>
                </div>
              ))}
            </div>

            {/* 警示条 */}
            {result.warnings && result.warnings.length > 0 && (
              <div
                className="rounded-lg p-3 text-xs space-y-1"
                style={{ background: "#fff8e6", border: "1px solid #f0e0b0", color: "#7a5b00" }}
              >
                {result.warnings.map((w, i) => (
                  <div key={i}>⚠️ {w}</div>
                ))}
              </div>
            )}

            {/* 现金流 */}
            <div className="rounded-xl bg-white p-4 shadow-sm" style={{ border: "1px solid var(--border)" }}>
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold">现金流</h3>
                <select
                  value={series}
                  onChange={(e) => setSeries(e.target.value)}
                  className="rounded-md px-2 py-1 text-xs bg-white"
                  style={{ border: "1px solid var(--border)" }}
                >
                  {result.cashflowSeries.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              {series && <CashflowChart rows={result.cashflow} series={series} />}
              <div className="mt-3 max-h-64 overflow-auto">
                <table className="w-full text-xs tabular">
                  <thead className="sticky top-0 bg-white">
                    <tr style={{ color: "var(--muted)" }}>
                      <th className="text-left p-1.5">期间</th>
                      {result.cashflowSeries.map((s) => (
                        <th key={s.key} className="text-right p-1.5">
                          {s.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.cashflow.map((row, i) => (
                      <tr key={i} className="border-t" style={{ borderColor: "var(--border)" }}>
                        <td className="p-1.5 whitespace-nowrap">
                          {String(row.date)}
                          {row.label ? ` · ${row.label}` : ""}
                        </td>
                        {result.cashflowSeries.map((s) => {
                          const v = Number(row[s.key] ?? 0);
                          return (
                            <td
                              key={s.key}
                              className="text-right p-1.5"
                              style={{ color: v < 0 ? "var(--negative)" : undefined }}
                            >
                              {formatValue(v, "currency", model.currency)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 敏感性 */}
            {result.sensitivity.length > 0 && (
              <div className="grid gap-4 xl:grid-cols-2">
                {result.sensitivity.map((g, i) => (
                  <div
                    key={i}
                    className="rounded-xl bg-white p-4 shadow-sm"
                    style={{ border: "1px solid var(--border)" }}
                  >
                    <h3 className="font-semibold mb-3 text-sm">{g.title}</h3>
                    <Heatmap grid={g} currency={model.currency} />
                  </div>
                ))}
              </div>
            )}

            {/* 利润瀑布 */}
            {result.waterfall.length > 0 && (
              <div className="rounded-xl bg-white p-4 shadow-sm" style={{ border: "1px solid var(--border)" }}>
                <h3 className="font-semibold mb-3">利润瀑布（欧式）</h3>
                <WaterfallChart tiers={result.waterfall} currency={model.currency} />
              </div>
            )}
          </>
        )}

        {!result && !error && (
          <div className="text-sm" style={{ color: "var(--muted)" }}>
            正在加载默认情景测算…
          </div>
        )}
      </section>
    </div>
  );
}
