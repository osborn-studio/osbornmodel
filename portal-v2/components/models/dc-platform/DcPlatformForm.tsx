"use client";

// 左侧输入半区：从 components/DcPlatformStudio.tsx 逐字迁移的区域预设选择器 + 分相编辑表 + 假设编辑表 + 标量输入。
// NumCell / ScalarField 为 DC-Platform 专属输入控件（非通用 ui/Field），随本文件迁移，不强制复用。

import type { DcPhase } from "@/lib/dc/dcPlatformModel";
import type { ScalarConfig } from "@/lib/models/dc-platform/config";

export function DcPlatformForm({
  presetKey, presets, phases, config, applyPreset, setPhase, setCfg, reset,
}: {
  presetKey: string;
  presets: { key: string; region: string; label: string; calibrated?: boolean }[];
  phases: DcPhase[];
  config: ScalarConfig;
  applyPreset: (k: string) => void;
  setPhase: (i: number, patch: Partial<DcPhase>) => void;
  setCfg: (key: keyof ScalarConfig, v: number) => void;
  reset: () => void;
}) {
  return (
    <>
      {/* ── 区域预设选择器 ── */}
      <div className="rf-preset-bar rf-fade" style={{ animationDelay: "20ms" }}>
        <label className="flex flex-col" style={{ gap: 5 }}>
          <span style={{ fontSize: 10.5, color: "var(--muted)", letterSpacing: ".02em", whiteSpace: "nowrap" }}>区域预设</span>
          <div className="rf-field rf-select">
            <select
              value={presetKey}
              onChange={(e) => applyPreset(e.target.value)}
              style={{ width: "100%", border: 0, background: "transparent", outline: "none", fontSize: 13, color: "var(--ink)", cursor: "pointer" }}
            >
              {presets.map((p) => (
                <option key={p.key} value={p.key}>
                  {`${p.region} · ${p.label}`} {p.calibrated ? "✅" : "⚠️"}
                </option>
              ))}
            </select>
          </div>
        </label>
      </div>

      {/* ── 假设编辑 ── */}
      <Card title="假设编辑 · 实时重算" delay={180} className="rf-mt"
        right={<button type="button" className="rf-btn rf-btn-ghost rf-btn-sm" onClick={reset}>重置当前案例</button>}>
        <div style={{ fontSize: 11.5, color: "var(--soft)", marginBottom: 14 }}>
          每相可改 IT 负荷 / fit-out capex / 年租金 / 稳定收入 / 稳定 EBITDA，所有输入即时驱动上方测算。
        </div>
        <div className="overflow-x-auto thin-scroll">
          <table className="rf-table rf-edit-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>相</th>
                <th style={{ textAlign: "right" }}>IT 负荷 (MW)</th>
                <th style={{ textAlign: "right" }}>fit-out capex</th>
                <th style={{ textAlign: "right" }}>年租金</th>
                <th style={{ textAlign: "right" }}>稳定收入</th>
                <th style={{ textAlign: "right" }}>稳定 EBITDA</th>
              </tr>
            </thead>
            <tbody>
              {phases.map((p, i) => (
                <tr key={i} className="rf-row">
                  <td style={{ fontWeight: 600 }}>{p.name}</td>
                  <td><NumCell value={p.itLoadMW} onChange={(v) => setPhase(i, { itLoadMW: v })} /></td>
                  <td><NumCell value={p.devCapex} onChange={(v) => setPhase(i, { devCapex: v })} /></td>
                  <td><NumCell value={p.rentPerYear ?? 0} onChange={(v) => setPhase(i, { rentPerYear: v })} /></td>
                  <td><NumCell value={p.stabRevenue ?? 0} onChange={(v) => setPhase(i, { stabRevenue: v })} /></td>
                  <td><NumCell value={p.stabEbitda ?? 0} onChange={(v) => setPhase(i, { stabEbitda: v })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rf-scalars">
          <ScalarField label="退出 EV/EBITDA" suffix="×" value={config.exitEvEbitda} onChange={(v) => setCfg("exitEvEbitda", v)} />
          <ScalarField label="LTV / Capex" suffix="%" value={config.ltvOnCapex * 100} onChange={(v) => setCfg("ltvOnCapex", v / 100)} />
          <ScalarField label="利率" suffix="%" value={config.interestRate * 100} onChange={(v) => setCfg("interestRate", v / 100)} />
          <ScalarField label="稳定后持有年数" value={config.holdYearsAfterStab} step="1" onChange={(v) => setCfg("holdYearsAfterStab", v)} />
        </div>
      </Card>
    </>
  );
}

/* ════════════════════════ 输入控件 ════════════════════════ */
function NumCell({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="rf-field" style={{ minWidth: 92 }}>
      <input type="number" step="any" className="num" value={Number.isFinite(value) ? value : 0}
        onChange={(e) => { const x = parseFloat(e.target.value); onChange(Number.isFinite(x) ? x : 0); }}
        style={{ width: "100%", border: 0, background: "transparent", outline: "none", fontSize: 12.5, color: "var(--ink)", textAlign: "right" }} />
    </div>
  );
}

function ScalarField({ label, value, onChange, suffix, step = "any" }: {
  label: string; value: number; onChange: (v: number) => void; suffix?: string; step?: string;
}) {
  return (
    <label className="flex flex-col" style={{ gap: 5 }}>
      <span style={{ fontSize: 10.5, color: "var(--muted)", letterSpacing: ".02em", whiteSpace: "nowrap" }}>{label}</span>
      <div className="rf-field">
        <input type="number" step={step} className="num" value={Number.isFinite(value) ? value : 0}
          onChange={(e) => { const x = parseFloat(e.target.value); onChange(Number.isFinite(x) ? x : 0); }}
          style={{ width: "100%", border: 0, background: "transparent", outline: "none", fontSize: 12.5, color: "var(--ink)" }} />
        {suffix && <span style={{ fontSize: 10, color: "var(--soft)" }}>{suffix}</span>}
      </div>
    </label>
  );
}

/* ════════════════════════ 通用卡片（本文件内输入区使用） ════════════════════════ */
function Card({ title, right, delay = 0, className, children }: { title: string; right?: React.ReactNode; delay?: number; className?: string; children: React.ReactNode }) {
  return (
    <div className={`rf-card rf-fade ${className ?? ""}`} style={{ animationDelay: `${delay}ms`, padding: 22 }}>
      <div className="flex items-center justify-between flex-wrap" style={{ gap: 10, marginBottom: 16 }}>
        <div className="rf-section-title" style={{ marginBottom: 0 }}>{title}</div>
        {right}
      </div>
      {children}
    </div>
  );
}
