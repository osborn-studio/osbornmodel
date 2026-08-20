"use client";

import type { ValuationInputs, ValuationProfileConfig } from "@/lib/valuation-workbench/types";

export function ValuationForm({ config, inputs, loading, onChange, onRun }: {
  config: ValuationProfileConfig;
  inputs: ValuationInputs;
  loading: boolean;
  onChange: (key: string, value: number) => void;
  onRun: () => void;
}) {
  return (
    <aside className="overflow-hidden rounded-2xl bg-white lg:sticky lg:top-[70px]" style={{ border: "1px solid var(--border)" }}>
      <div className="px-4 py-4" style={{ borderBottom: "1px solid var(--border)" }}>
        <p className="num mb-1 text-[10px] font-semibold tracking-[.13em]" style={{ color: "var(--gold)" }}>{config.eyebrow}</p>
        <h2 className="text-sm font-semibold">输入与假设</h2>
        <p className="mt-1 text-[11px] leading-5" style={{ color: "var(--muted)" }}>{config.method}</p>
      </div>
      <div className="grid max-h-[calc(100dvh-250px)] grid-cols-2 gap-3 overflow-auto p-4 thin-scroll">
        {config.fields.map((field) => {
          const raw = Number(inputs[field.key] ?? 0);
          const shown = field.type === "percent" ? raw * 100 : raw;
          const min = field.min === undefined ? undefined : field.type === "percent" ? field.min * 100 : field.min;
          const max = field.max === undefined ? undefined : field.type === "percent" ? field.max * 100 : field.max;
          return (
            <label key={field.key} htmlFor={`valuation-${field.key}`} className="flex min-w-0 flex-col gap-1.5">
              <span className="truncate text-[11px]" style={{ color: "var(--muted)" }} title={field.help}>{field.label}{field.type === "percent" ? " (%)" : ""}</span>
              <span className="flex items-center gap-1.5 rounded-lg px-2.5 py-2" style={{ background: "#f7f9fc", border: "1px solid var(--border)" }}>
                <input
                  id={`valuation-${field.key}`}
                  type="number"
                  value={Number.isFinite(shown) ? shown : ""}
                  min={min}
                  max={max}
                  step={field.type === "percent" ? 0.1 : field.step ?? "any"}
                  onChange={(event) => onChange(field.key, field.type === "percent" ? Number(event.target.value) / 100 : Number(event.target.value))}
                  className="num min-w-0 flex-1 bg-transparent text-[12px] outline-none"
                />
                {field.unit && <small className="shrink-0 text-[10px]" style={{ color: "var(--soft)" }}>{field.unit}</small>}
              </span>
            </label>
          );
        })}
      </div>
      <div className="p-4" style={{ borderTop: "1px solid var(--border)" }}>
        <button type="button" onClick={onRun} disabled={loading}
          className="w-full rounded-[10px] px-4 py-2.5 text-[13px] font-semibold text-white transition active:translate-y-px disabled:opacity-60"
          style={{ background: "var(--navy)" }}>
          {loading ? "计算中…" : "重算并审计"}
        </button>
      </div>
    </aside>
  );
}
