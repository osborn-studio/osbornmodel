"use client";

// 瘦编排器：从 components/GroupEffectLedger.tsx 的默认导出主体逐字迁移状态/计算逻辑，
// 渲染改为组合 GroupEffectOverview（总览：指标带+分布）→ GroupEffectForm（输入半区：JSON 粘贴 +
// 阈值配置）→ GroupEffectTabs（tab 栏 + tab 内容），顺序与原文件渲染顺序完全一致。原文件内的
// 作用域样式 <Styles/> 一并保留在此，因 Form/Viz 仍依赖其中的 ge-* class。旧页面专属头部已移除，
// chrome 交由 ModelShell 负责。

import { useMemo, useState } from "react";
import {
  computeLedger,
  DEFAULT_CONFIG,
  type SignalRecord,
  type LedgerConfig,
} from "@/lib/signals/groupEffectLedger";
import sample from "@/lib/signals/sample-records.json";
import { GroupEffectForm } from "./GroupEffectForm";
import { GroupEffectOverview, GroupEffectTabs, type TabKey } from "./GroupEffectViz";

/* ════════════════════════ 主组件 ════════════════════════ */
export default function GroupEffectLedger() {
  const [records, setRecords] = useState<SignalRecord[]>(sample as SignalRecord[]);
  const [config, setConfig] = useState<Partial<LedgerConfig>>({});
  const [raw, setRaw] = useState("");
  const [parseError, setParseError] = useState("");
  const [tab, setTab] = useState<TabKey>("strong");

  const ledger = useMemo(() => computeLedger(records, config), [records, config]);

  function applyJSON() {
    const text = raw.trim();
    if (!text) {
      setParseError("请粘贴 JSON 记录数组。");
      return;
    }
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        setParseError("JSON 必须是记录数组（[]）。");
        return;
      }
      setParseError("");
      setRecords(parsed as SignalRecord[]);
    } catch (e) {
      setParseError(`JSON 解析失败：${(e as Error).message}`);
    }
  }
  function useSample() {
    setRaw("");
    setParseError("");
    setRecords(sample as SignalRecord[]);
    setConfig({});
  }
  function setCfg(key: keyof LedgerConfig, v: string) {
    const n = parseFloat(v);
    setConfig((c) => ({ ...c, [key]: Number.isFinite(n) ? n : (DEFAULT_CONFIG[key] as number) }));
  }
  const cfgVal = (key: keyof LedgerConfig): number =>
    (config[key] as number | undefined) ?? (DEFAULT_CONFIG[key] as number);

  return (
    <div style={{ marginTop: 28 }}>
      <Styles />

      <GroupEffectOverview ledger={ledger} />

      <GroupEffectForm
        raw={raw} setRaw={setRaw} parseError={parseError} applyJSON={applyJSON} useSample={useSample}
        cfgVal={cfgVal} setCfg={setCfg} asOf={ledger.dashboard.asOf}
      />

      <GroupEffectTabs ledger={ledger} tab={tab} setTab={setTab} reentryPct={cfgVal("reentryDeviationPct")} />
    </div>
  );
}

/* ════════════════════════ 作用域样式 ════════════════════════ */
function Styles() {
  return (
    <style>{`
      .ge-card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
        box-shadow: 0 1px 2px rgba(15,27,48,.04), 0 18px 36px -28px rgba(15,27,48,.2); }
      .ge-section-title { font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: #b03a5b; font-weight: 600; margin-bottom: 14px; }

      .ge-textarea { width: 100%; min-height: 92px; resize: vertical; padding: 10px 12px; border-radius: 10px;
        font-size: 12px; font-family: var(--font-mono, ui-monospace, monospace); line-height: 1.5;
        border: 1px solid var(--border); background: #fbfcfe; color: var(--ink); outline: none; }
      .ge-textarea:focus { border-color: #b03a5b; box-shadow: 0 0 0 3px rgba(176,58,91,.12); }

      .ge-cfg { width: 100%; padding: 6px 8px; border-radius: 8px; font-size: 12.5px;
        border: 1px solid var(--border); background: #fbfcfe; color: var(--ink); outline: none; }
      .ge-cfg:focus { border-color: #b03a5b; box-shadow: 0 0 0 3px rgba(176,58,91,.12); }

      .ge-btn { display: inline-flex; align-items: center; padding: 8px 18px; border-radius: 10px;
        font-weight: 600; font-size: 13px; cursor: pointer; border: 1px solid transparent; }
      .ge-btn-accent { color: #fff; border: 0; background: #b03a5b;
        box-shadow: 0 8px 18px -10px rgba(176,58,91,.7); }
      .ge-btn-accent:hover { filter: brightness(1.05); }
      .ge-btn-ghost { background: var(--surface); color: var(--ink); border: 1px solid var(--border); }
      .ge-btn-ghost:hover { background: var(--border-soft); }

      .ge-tabs { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--border); margin-bottom: 16px; }
      .ge-tab { padding: 9px 14px; font-size: 13px; font-weight: 600; color: var(--muted);
        background: none; border: 0; border-bottom: 2px solid transparent; cursor: pointer; margin-bottom: -1px; }
      .ge-tab:hover { color: var(--ink); }

      .ge-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
      .ge-table th { font-weight: 500; color: var(--soft); font-size: 11px; padding: 8px 11px;
        border-bottom: 1px solid var(--border); white-space: nowrap; letter-spacing: .02em; }
      .ge-table td { padding: 7px 11px; border-bottom: 1px solid var(--border-soft); white-space: nowrap; }
      .ge-row { transition: background .12s; }
      .ge-row:hover { background: var(--border-soft); }
      .ge-sticky { position: sticky; top: 0; background: var(--surface); z-index: 1; }
    `}</style>
  );
}
