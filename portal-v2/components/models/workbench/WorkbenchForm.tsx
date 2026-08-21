"use client";

// 左侧输入半区：从 components/ModelWorkbench.tsx 逐字迁移的分组输入表单（含 Field 控件、
// 设为基准/重算按钮、可折叠分组）。GOLDEN RULE：JSX/className/style 逐字保留，行为不变。

import type { ComputeResult, InputField } from "@/lib/engine/types";
import type { Vals } from "@/lib/models/workbench/logic";
import { isTextFieldType } from "@/lib/engine/text-fields";
import { Recalc, Chevron } from "@/components/icons";

export function WorkbenchForm({
  vals, groups, baseline, loading, result, visible, setField, run, setBaseline,
}: {
  vals: Vals;
  groups: [string, InputField[]][];
  baseline: Record<string, number> | null;
  loading: boolean;
  result: ComputeResult | null;
  visible: (f: InputField) => boolean;
  setField: (f: InputField, raw: string) => void;
  run: (current: Vals) => void;
  setBaseline: (v: Record<string, number> | null) => void;
}) {
  return (
    <aside className="rounded-2xl bg-white overflow-hidden lg:sticky lg:top-[70px]" style={{ border: "1px solid var(--border)" }}>
      <div className="flex items-center justify-between gap-2 px-4 py-3.5" style={{ borderBottom: "1px solid var(--border)" }}>
        <div className="flex flex-col gap-0.5 min-w-0">
          <b className="text-sm leading-none">输入与假设</b>
          <span style={{ fontSize: 10.5, color: "var(--soft)", letterSpacing: ".02em" }}>
            {baseline ? "已钉基准 · 调参后重算看 Δ" : "改假设后点重算"}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => result && setBaseline(baseline ? null : { ...result.outputs })}
            disabled={!result}
            title={baseline ? "清除已钉基准" : "把当前结果设为对比基准"}
            className="text-[12px] font-semibold rounded-[9px] disabled:opacity-40 active:translate-y-px transition"
            style={{
              padding: "7px 11px",
              color: baseline ? "var(--negative)" : "var(--navy)",
              background: "#fff",
              border: `1px solid ${baseline ? "#f3c4c4" : "var(--border)"}`,
            }}>
            {baseline ? "清除基准" : "设为基准"}
          </button>
          <button onClick={() => run(vals)} disabled={loading}
            className="flex items-center gap-2 text-white text-[13px] font-semibold rounded-[10px] disabled:opacity-60 active:translate-y-px active:scale-[.99] transition"
            style={{ padding: "8px 14px", background: "linear-gradient(135deg,var(--navy),var(--navy2))", boxShadow: "0 8px 18px -9px rgba(46,90,158,.8), inset 0 1px 0 rgba(255,255,255,.2)" }}>
            <Recalc /> {loading ? "测算中" : "重算"}
          </button>
        </div>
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
  );
}

function Field({ f, vals, onChange }: { f: InputField; vals: Vals; onChange: (f: InputField, raw: string) => void }) {
  const isToggleSelect = f.type === "select" && (f.options?.length ?? 0) === 2;
  // 一等文本字段类型（WP-23 0.10.0，Core 本地契约）：textarea / text-series 渲染为
  // 可访问的多行文本输入（序列解析/勾稽校验留在服务端引擎，黑匣子约束）。
  // 共享组件经本地运行时判别识别文本字段（共享 FieldType 不感知 Core 类型）。
  if (isTextFieldType(f.type)) {
    const isSeries = f.type === "text-series";
    return (
      <label className="flex flex-col gap-1.5" style={{ gridColumn: "1 / -1" }}>
        <span style={{ fontSize: 11, color: "var(--muted)" }} title={f.help}>{f.label}</span>
        <textarea
          value={String(vals[f.key] ?? "")}
          onChange={(e) => onChange(f, e.target.value)}
          rows={isSeries ? 2 : 3}
          aria-label={f.label}
          spellCheck={false}
          placeholder={isSeries ? "如：120, 180, 240, 300, 360" : ""}
          className="rounded-lg outline-none"
          style={{ background: "#f7f9fc", border: "1px solid var(--border)", padding: "8px 9px", fontSize: 12.5, resize: "vertical" }}
        />
        {f.help && <span style={{ fontSize: 10, color: "var(--soft)" }}>{f.help}</span>}
      </label>
    );
  }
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
