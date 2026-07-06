"use client";

// 瘦编排器：从 components/DcPlatformStudio.tsx 的默认导出主体逐字迁移状态/计算逻辑，
// 渲染改为组合 DcPlatformForm（输入半区）+ DcPlatformViz（输出半区）。原文件内的作用域样式
// <Styles/> 一并保留在此，因 Form/Viz 仍依赖其中的 rf-* class。旧页面专属头部已移除，chrome 交由 ModelShell 负责。

import { useMemo, useState } from "react";
import { computeModel, PRESET_JAPAN, listPresets, type DcPhase } from "@/lib/dc/dcPlatformModel";
import { type ScalarConfig, SEED_CONFIG, configFromPreset, clonePresetPhases, clonePhases } from "@/lib/models/dc-platform/config";
import { DcPlatformForm } from "./DcPlatformForm";
import { DcPlatformViz } from "./DcPlatformViz";

/* ════════════════════════ 主组件 ════════════════════════ */
export default function DcPlatformStudio() {
  const [presetKey, setPresetKey] = useState("japan");
  const [phases, setPhases] = useState<DcPhase[]>(() => clonePhases());
  const [config, setConfig] = useState<ScalarConfig>(() => ({ ...SEED_CONFIG }));

  const presets = useMemo(() => listPresets(), []);
  const model = useMemo(() => computeModel({ preset: presetKey, ...config, phases }), [presetKey, config, phases]);

  function setPhase(i: number, patch: Partial<DcPhase>) {
    setPhases((arr) => arr.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  }
  function setCfg(key: keyof ScalarConfig, v: number) {
    setConfig((c) => ({ ...c, [key]: v }));
  }
  /* 切换预设：重置 workbench 到该预设（phases 深拷贝、标量配置重读）。 */
  function applyPreset(k: string) {
    setPresetKey(k);
    setPhases(clonePresetPhases(k));
    setConfig(configFromPreset(k));
  }
  function reset() {
    applyPreset(presetKey);
  }

  return (
    <div style={{ marginTop: 28 }}>
      <Styles />

      <DcPlatformForm
        presetKey={presetKey} presets={presets} phases={phases} config={config}
        applyPreset={applyPreset} setPhase={setPhase} setCfg={setCfg} reset={reset}
      />

      <div className="rf-mt">
        <DcPlatformViz model={model} />
      </div>
    </div>
  );
}

/* ════════════════════════ 作用域样式 ════════════════════════ */
function Styles() {
  return (
    <style>{`
      .rf-grid2 { display: grid; gap: 20px; align-items: start; grid-template-columns: 1fr; }
      @media (min-width: 900px) { .rf-grid2 { grid-template-columns: 1.2fr 1fr; } }
      .rf-mt { margin-top: 20px; }

      .rf-card { background: var(--surface); border: 1px solid var(--border); border-radius: 18px;
        box-shadow: 0 1px 2px rgba(15,27,48,.04), 0 18px 36px -28px rgba(15,27,48,.22); }
      .rf-section-title { font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: #2e75b6; font-weight: 600; }

      .rf-metrics { display: grid; grid-template-columns: repeat(auto-fill,minmax(120px,1fr)); gap: 16px; }

      .rf-btn { display: inline-flex; align-items: center; gap: 7px; padding: 10px 22px; border-radius: 10px;
        font-weight: 600; font-size: 14px; cursor: pointer; border: 1px solid transparent; transition: transform .1s, box-shadow .15s, opacity .15s; }
      .rf-btn:disabled { opacity: .55; cursor: not-allowed; }
      .rf-btn:not(:disabled):active { transform: translateY(1px); }
      .rf-btn-sm { padding: 7px 14px; font-size: 12.5px; }
      .rf-btn-ghost { background: var(--surface); color: var(--ink); border: 1px solid var(--border); }
      .rf-btn-ghost:not(:disabled):hover { background: var(--border-soft); }

      .rf-field { display: flex; align-items: center; gap: 6px; border-radius: 9px; background: #f7f9fc;
        border: 1px solid var(--border); padding: 7px 9px; transition: border-color .15s, box-shadow .15s; }
      .rf-field:focus-within { border-color: #2e75b6; box-shadow: 0 0 0 3px rgba(46,117,182,.12); }

      .rf-preset-bar { margin-bottom: 16px; max-width: 460px; }
      .rf-select { padding: 6px 9px; }
      .rf-select select { appearance: none; -webkit-appearance: none; padding-right: 4px; }

      .rf-scalars { display: grid; grid-template-columns: repeat(auto-fill,minmax(150px,1fr)); gap: 12px;
        margin-top: 18px; padding-top: 16px; border-top: 1px dashed var(--border); }

      /* hero */
      .rf-hero { position: relative; overflow: hidden; border-radius: 18px; padding: 24px 26px; color: #eaf2fd;
        background: radial-gradient(120% 120% at 88% -25%,rgba(70,150,210,.45),transparent 58%),linear-gradient(135deg,#16294a,#234b86);
        box-shadow: 0 24px 48px -26px rgba(20,40,80,.7); }
      .rf-hero-grid { position: absolute; inset: 0;
        background-image: linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);
        background-size: 32px 32px; -webkit-mask-image: radial-gradient(110% 90% at 82% 8%,#000,transparent 72%);
        mask-image: radial-gradient(110% 90% at 82% 8%,#000,transparent 72%); }
      .rf-hero-headline { display: grid; grid-template-columns: repeat(auto-fit,minmax(120px,1fr)); gap: 18px; margin-top: 16px; }
      .rf-hero-strip { display: grid; grid-template-columns: repeat(auto-fit,minmax(120px,1fr)); gap: 14px;
        margin-top: 20px; padding-top: 18px; border-top: 1px solid rgba(255,255,255,.14); }
      .rf-hero-stripcell { }

      /* tables */
      .rf-table { border-collapse: collapse; }
      .rf-table th { font-weight: 500; color: var(--soft); font-size: 11px; padding: 9px 11px;
        border-bottom: 1px solid var(--border); white-space: nowrap; letter-spacing: .02em; }
      .rf-table td { font-size: 13px; padding: 9px 11px; border-bottom: 1px solid var(--border-soft); white-space: nowrap; }
      .rf-edit-table td { padding: 6px 8px; }
      .rf-row { transition: background .12s; }
      .rf-row:hover { background: var(--border-soft); }

      /* cashflow chart */
      .rf-cf { width: 100%; }
      .rf-cf-plot { position: relative; display: flex; align-items: stretch; gap: 6px; height: 180px; }
      .rf-cf-zero { position: absolute; left: 0; right: 0; height: 1px; background: var(--border); }
      .rf-cf-col { flex: 1; position: relative; min-width: 0; }
      .rf-cf-bars { position: absolute; inset: 0; display: flex; justify-content: center; gap: 3px; }
      .rf-cf-bar { position: absolute; width: 38%; border-radius: 3px 3px 0 0; left: 12%; }
      .rf-cf-bar-l { left: 50%; border-radius: 3px 3px 0 0; }
      .rf-cf-axis { display: flex; gap: 6px; margin-top: 6px; }
      .rf-cf-axis span { flex: 1; text-align: center; font-size: 10px; color: var(--soft); min-width: 0; }

      /* fade-in */
      .rf-fade { opacity: 0; transform: translateY(8px); animation: rf-in .5s cubic-bezier(.22,.61,.36,1) forwards; }
      @keyframes rf-in { to { opacity: 1; transform: none; } }
      @media (prefers-reduced-motion: reduce) {
        .rf-fade { animation: none; opacity: 1; transform: none; }
      }
    `}</style>
  );
}
