"use client";

// 左侧假设编辑栏：从 components/DcfStudio.tsx 的 AssumptionRail（原第 327-407 行）逐字迁移，仅更名 + 改用共享 UI 基础组件。

import { Field, FieldGrid, Group } from "@/components/ui/Field";
import type { Draft, DcfResult } from "@/lib/models/dcf/types";

export function DcfForm({
  draft, result, unit, dirty, recomputing, setNum, setLine, addLine, removeLine, onRecompute, onReset,
}: {
  draft: Draft; result: DcfResult; unit: string; dirty: boolean; recomputing: boolean;
  setNum: (k: keyof Omit<Draft, "lines">, v: string) => void;
  setLine: (i: number, patch: Partial<Draft["lines"][number]>) => void;
  addLine: () => void; removeLine: (i: number) => void;
  onRecompute: () => void; onReset: () => void;
}) {
  return (
    <aside className="rf-rail">
      <div className="flex items-center justify-between" style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)" }}>
        <b style={{ fontSize: 13.5 }}>假设与驱动</b>
        <button type="button" onClick={onRecompute} disabled={recomputing} className="rf-recalc">
          <span className={recomputing ? "rf-spin rf-spin-light" : ""} style={{ display: recomputing ? "inline-block" : "none" }} />
          {recomputing ? "重算中…" : "重算"}
        </button>
      </div>

      {dirty && !recomputing && (
        <div style={{ padding: "8px 16px", fontSize: 11.5, color: "var(--blue)", background: "var(--border-soft)", borderBottom: "1px solid var(--border)" }}>
          假设已修改，点击「重算」更新估值。
        </div>
      )}

      <div className="rf-rail-body thin-scroll">
        {/* 估值核心 */}
        <Group title="估值核心" open>
          <FieldGrid>
            <Field label="WACC" suffix="%" value={draft.wacc} onChange={(v) => setNum("wacc", v)} />
            <Field label="永续增长 g" suffix="%" value={draft.terminalG} onChange={(v) => setNum("terminalG", v)} />
            <Field label="预测年数" value={draft.forecastYears} onChange={(v) => setNum("forecastYears", v)} step="1" />
            <Field label="退出 EV/EBITDA" suffix="×" value={draft.exitEvEbitda} onChange={(v) => setNum("exitEvEbitda", v)} />
            <Field label="稀释股本" value={draft.sharesDiluted} onChange={(v) => setNum("sharesDiluted", v)} />
            <Field label={`净负债 ${unit}`} value={draft.netDebt} onChange={(v) => setNum("netDebt", v)} />
          </FieldGrid>
        </Group>

        {/* 成本结构 */}
        <Group title="成本结构（占收入 %）" open>
          <FieldGrid>
            <Field label="毛利率" suffix="%" value={draft.grossMarginPct} onChange={(v) => setNum("grossMarginPct", v)} />
            <Field label="销管 SG&A" suffix="%" value={draft.sgaPct} onChange={(v) => setNum("sgaPct", v)} />
            <Field label="研发 R&D" suffix="%" value={draft.rdPct} onChange={(v) => setNum("rdPct", v)} />
            <Field label="股权激励 SBC" suffix="%" value={draft.sbcPct} onChange={(v) => setNum("sbcPct", v)} />
            <Field label="折旧摊销 D&A" suffix="%" value={draft.daPct} onChange={(v) => setNum("daPct", v)} />
            <Field label="资本开支" suffix="%" value={draft.capexPct} onChange={(v) => setNum("capexPct", v)} />
            <Field label="营运资本/收入" suffix="%" value={draft.wcPctOfRev} onChange={(v) => setNum("wcPctOfRev", v)} />
            <Field label="税率" suffix="%" value={draft.taxRate} onChange={(v) => setNum("taxRate", v)} />
          </FieldGrid>
        </Group>

        {/* 收入分部 */}
        <Group title="收入分部" open>
          <div className="flex flex-col" style={{ gap: 10 }}>
            {draft.lines.map((l, i) => (
              <div key={i} className="rf-line">
                <div className="flex items-center gap-1.5" style={{ marginBottom: 7 }}>
                  <input className="rf-input rf-input-sm" style={{ flex: 1 }} value={l.name} placeholder="分部名"
                    onChange={(e) => setLine(i, { name: e.target.value })} />
                  <button type="button" className="rf-x" title="删除分部" aria-label="删除分部"
                    onClick={() => removeLine(i)} disabled={draft.lines.length <= 1}>×</button>
                </div>
                <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <Field label={`基期收入 ${unit}`} value={l.baseRevenue} onChange={(v) => setLine(i, { baseRevenue: v })} compact />
                  <Field label="CAGR" suffix="%" value={l.cagr} onChange={(v) => setLine(i, { cagr: v })} compact />
                </div>
              </div>
            ))}
            <button type="button" className="rf-add" onClick={addLine}>+ 添加收入分部</button>
          </div>
        </Group>

        <div style={{ padding: "12px 16px 16px", borderTop: "1px solid var(--border-soft)" }}>
          <button type="button" className="rf-btn rf-btn-ghost" style={{ width: "100%", justifyContent: "center" }}
            onClick={onReset} disabled={!dirty}>恢复 AI 原始假设</button>
        </div>
      </div>
    </aside>
  );
}
