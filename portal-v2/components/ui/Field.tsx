"use client";
import React from "react";

// 表单基础组件：从 DcfStudio.tsx 抽取（原第 409-436 行），行为/样式逐字保留，供各模型复用。

export function Group({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} style={{ borderBottom: "1px solid var(--border-soft)" }}>
      <summary className="rf-summary">
        {title}
        <span className="cv" style={{ color: "var(--soft)", transition: "transform .2s" }}><Chevron /></span>
      </summary>
      <div style={{ padding: "2px 16px 16px" }}>{children}</div>
    </details>
  );
}
export function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 9 }}>{children}</div>;
}
export function Field({ label, value, onChange, suffix, step = "any", compact }: {
  label: string; value: string; onChange: (v: string) => void; suffix?: string; step?: string; compact?: boolean;
}) {
  return (
    <label className="flex flex-col" style={{ gap: 5 }}>
      <span style={{ fontSize: compact ? 9.5 : 10.5, color: "var(--muted)", letterSpacing: ".02em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={label}>{label}</span>
      <div className="rf-field">
        <input type="number" step={step} className="num" value={value} onChange={(e) => onChange(e.target.value)}
          style={{ width: "100%", border: 0, background: "transparent", outline: "none", fontSize: 12.5, color: "var(--ink)" }} />
        {suffix && <span style={{ fontSize: 10, color: "var(--soft)" }}>{suffix}</span>}
      </div>
    </label>
  );
}

// DcfStudio.tsx 原第 881-883 行的局部 Chevron（与 icons.tsx 的同名导出样式不同，Group 依赖此版本，保持逐字一致）。
function Chevron() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>;
}
