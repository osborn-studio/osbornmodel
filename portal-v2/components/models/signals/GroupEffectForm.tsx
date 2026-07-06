"use client";

// 左侧输入半区：从 components/GroupEffectLedger.tsx 逐字迁移的「数据 / 阈值」卡片
// （信号记录 JSON 粘贴 + 解析 + 分级阈值配置）。CfgField 为本卡片专属输入控件，随本文件迁移。

import { fmtDate } from "@/lib/models/signals/format";
import type { LedgerConfig } from "@/lib/signals/groupEffectLedger";

export function GroupEffectForm({
  raw, setRaw, parseError, applyJSON, useSample, cfgVal, setCfg, asOf,
}: {
  raw: string;
  setRaw: (v: string) => void;
  parseError: string;
  applyJSON: () => void;
  useSample: () => void;
  cfgVal: (key: keyof LedgerConfig) => number;
  setCfg: (key: keyof LedgerConfig, v: string) => void;
  asOf: string;
}) {
  return (
    <section className="ge-card mb-6" style={{ padding: 20 }}>
      <H>数据 / 阈值</H>
      <div className="grid gap-[16px]" style={{ gridTemplateColumns: "1.3fr 1fr" }}>
        <div>
          <label className="block mb-1.5" style={{ fontSize: 11.5, color: "var(--muted)" }}>粘贴信号记录 JSON（数组）</label>
          <textarea
            className="ge-textarea thin-scroll"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder='[{"code":"600000.SH","name":"…","up":6.2,"dc":4.1,"source":"UP_TOP3","firstDate":20260629,"lastDate":20260629}]'
          />
          <div className="flex gap-2.5 mt-2.5 flex-wrap">
            <button type="button" className="ge-btn ge-btn-accent" onClick={applyJSON}>应用</button>
            <button type="button" className="ge-btn ge-btn-ghost" onClick={useSample}>用样例数据</button>
          </div>
          {parseError && <p style={{ color: "var(--negative)", fontSize: 12.5, marginTop: 10, fontWeight: 500 }}>{parseError}</p>}
        </div>
        <div>
          <label className="block mb-1.5" style={{ fontSize: 11.5, color: "var(--muted)" }}>分级阈值（实时重算）</label>
          <div className="grid gap-[9px]" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
            <CfgField label="强 UP" value={cfgVal("strongUP")} onChange={(v) => setCfg("strongUP", v)} />
            <CfgField label="强 DC" value={cfgVal("strongDC")} onChange={(v) => setCfg("strongDC", v)} />
            <CfgField label="中 UP" value={cfgVal("midUP")} onChange={(v) => setCfg("midUP", v)} />
            <CfgField label="中 DC" value={cfgVal("midDC")} onChange={(v) => setCfg("midDC", v)} />
            <CfgField label="staleCount" value={cfgVal("staleCount")} onChange={(v) => setCfg("staleCount", v)} step="1" />
            <CfgField label="staleDays" value={cfgVal("staleDays")} onChange={(v) => setCfg("staleDays", v)} step="1" />
          </div>
          <p style={{ fontSize: 11, color: "var(--soft)", marginTop: 10, lineHeight: 1.55 }}>
            数据截至 {fmtDate(asOf)} · 同一批记录与配置永远得到同一份台账。
          </p>
        </div>
      </div>
    </section>
  );
}

/* ════════════════════════ 小组件 ════════════════════════ */
function H({ children }: { children: React.ReactNode }) {
  return <div className="ge-section-title">{children}</div>;
}

function CfgField({ label, value, onChange, step = "any" }: { label: string; value: number; onChange: (v: string) => void; step?: string }) {
  return (
    <label className="flex flex-col" style={{ gap: 4 }}>
      <span style={{ fontSize: 10, color: "var(--muted)", whiteSpace: "nowrap" }}>{label}</span>
      <input type="number" step={step} className="num ge-cfg" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
