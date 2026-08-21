"use client";

/**
 * WP-23：valuation-model-core 工作台（公共 URL /models/valuation-model-core）。
 *
 * 复用既有 ModelWorkbench（输入表单 / 结果可视化 / durable run / 历史与重放入口），
 * 并接入 WP-13 共享外壳：PlaygroundShell + AuditTabs + CheckPanel + EvidenceTable。
 * 本组件（及所有 React 组件）不含任何估值公式——审计数据全部来自服务端 compute
 * 结果（WP-23 audit 层）经 WP-11 adapter 组装；版本元组由服务端页面注入，
 * 避免把 engine/registry 代码打进浏览器 bundle（黑匣子约束）。
 */
import { useState } from "react";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";
import type { CoreComputeResult } from "@/lib/engine/models/valuation-model-core/audit";
import { toValuationRunResult } from "@/lib/playground/audit-envelope";
import type { VersionTuple, EvidenceRecord } from "@/lib/playground/types";
import { PlaygroundShell } from "@/components/playground/PlaygroundShell";
import { AuditTabs } from "@/components/playground/AuditTabs";
import { CheckPanel } from "@/components/playground/CheckPanel";
import { EvidenceTable } from "@/components/playground/EvidenceTable";
import ModelWorkbench from "@/components/models/workbench/ModelWorkbench";

export interface CoreWorkbenchProps {
  model: ModelMeta;
  version: VersionTuple;
  skillId: string;
  durableRunsEnabled: boolean;
}

/** 核心估值结论 → EvidenceRecord（认识状态固定为推断，UI 不得改标）。 */
export function coreEvidence(result: CoreComputeResult): EvidenceRecord[] {
  const o = result.outputs;
  const last = result.cashflow[result.cashflow.length - 1];
  return [
    {
      id: "core-ev",
      claim: "企业价值 EV（明确期 FCFF 现值 + 终值现值）",
      value: Number(o.enterpriseValue?.toFixed(2)),
      unit: "¥亿",
      currency: "CNY",
      entityScope: "valuation-model-core",
      epistemicStatus: "inference",
      sourceId: result.sources[0]?.id ?? "valuation-workbench-seven-sheet",
      confidence: "medium",
    },
    {
      id: "core-equity",
      claim: "股权价值（EV − 净债务）",
      value: Number(o.equityValue?.toFixed(2)),
      unit: "¥亿",
      currency: "CNY",
      entityScope: "valuation-model-core",
      epistemicStatus: "inference",
      sourceId: result.sources[0]?.id ?? "valuation-workbench-seven-sheet",
      confidence: "medium",
    },
    {
      id: "core-per-share",
      claim: "每股价值（股权价值 ÷ 总股本）",
      value: Number(o.perShare?.toFixed(3)),
      unit: "¥/股",
      currency: "CNY",
      entityScope: "valuation-model-core",
      epistemicStatus: "inference",
      sourceId: result.sources[0]?.id ?? "valuation-workbench-seven-sheet",
      confidence: "medium",
    },
    {
      id: "core-terminal-share",
      claim: `终值占 EV 比例（末年 FCFF ${typeof last?.fcff === "number" ? last.fcff.toFixed(2) : "—"} ¥亿）`,
      value: Number((o.terminalPctEv * 100).toFixed(1)),
      unit: "%",
      currency: "CNY",
      entityScope: "valuation-model-core",
      epistemicStatus: "inference",
      sourceId: result.sources[0]?.id ?? "valuation-workbench-seven-sheet",
      confidence: "low",
    },
  ];
}

/** 预测报表/现金流表列（assumption 模式含经营科目；statement 仅 FCFF 口径）。 */
const STATEMENT_COLUMNS = [
  { key: "revenue", label: "收入" },
  { key: "ebit", label: "EBIT" },
  { key: "nopat", label: "NOPAT" },
  { key: "da", label: "D&A" },
  { key: "capex", label: "CapEx" },
  { key: "deltaWc", label: "ΔWC" },
] as const;
const CASH_COLUMNS = [
  { key: "fcff", label: "FCFF" },
  { key: "discountedFcff", label: "折现 FCFF" },
] as const;

export function StatementTable({ rows }: { rows: CoreComputeResult["cashflow"] }) {  const hasOperating = rows.some((row) => row.revenue !== undefined);
  const columns = [...(hasOperating ? STATEMENT_COLUMNS : []), ...CASH_COLUMNS];
  return (
    <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="预测报表与现金流表">
      <table className="w-full min-w-[720px] border-collapse text-[11px]">
        <caption className="sr-only">预测期报表科目与现金流（金额单位 ¥亿）</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left" style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>年度</th>
            {columns.map((col) => (
              <th key={col.key} scope="col" className="py-2 text-right" style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.date}>
              <td className="num py-2 pr-3 text-left" style={{ borderBottom: "1px solid var(--border-soft)" }}>{row.label ?? row.date}</td>
              {columns.map((col) => {
                const value = row[col.key];
                return (
                  <td key={col.key} className="num py-2 pr-3 text-right" style={{ borderBottom: "1px solid var(--border-soft)" }}>
                    {typeof value === "number" ? value.toFixed(2) : "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 预测资产负债表（构造性轧差口径 — 派生日程，不得解读为完整三表）。
 * 数值全部来自 result.schedules.balance（audit 层由引擎输出加总而来），组件零重算。
 */
export function BalanceSheetTable({ rows, delta }: { rows: CoreComputeResult["schedules"]["balance"]; delta: number }) {
  return (
    <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="预测资产负债表（构造性轧差口径）">
      <table className="w-full min-w-[720px] border-collapse text-[11px]">
        <caption className="sr-only">构造性轧差口径资产负债表（净债务 plug + 累计 FCFF 权益侧轧差；金额单位 ¥亿）</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left" style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>年度</th>
            {["净债务（负债侧 plug）", "累计 FCFF（权益侧轧差）", "资产合计", "负债 + 权益合计", "配平偏差"].map((label) => (
              <th key={label} scope="col" className="py-2 text-right" style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.year}>
              <td className="num py-2 pr-3 text-left" style={{ borderBottom: "1px solid var(--border-soft)" }}>{row.year}</td>
              {[row.netDebt, row.cumulativeFcff, row.assets, row.liabilitiesAndEquity, row.delta].map((value, i) => (
                <td key={i} className="num py-2 pr-3 text-right" style={{ borderBottom: "1px solid var(--border-soft)" }}>
                  {typeof value === "number" ? value.toFixed(2) : "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px]" style={{ color: "var(--soft)" }}>
        派生日程：资产 = 净债务 + 累计 FCFF，残差按构造为 {delta.toFixed(9)}。引擎不含债务/权益明细表，
        此表不得解读为完整预测资产负债表；来源工作簿资产负债表校验未通过（见「来源与限制」）。
      </p>
    </div>
  );
}

/** DCF 输出明细（引擎 outputs 逐字引用；含折现口径与终值方法标注）。 */
export function DcfTable({ dcf }: { dcf: CoreComputeResult["schedules"]["dcf"] }) {
  const rows: [string, string][] = [
    ["折现口径", "mid-year（第 t 期折现因子 (1+WACC)^-(t+0.5)）"],
    ["终值方法", "Gordon 增长（TV = FCFFₙ×(1+g)/(WACC−g)）"],
    ["WACC", `${(dcf.wacc * 100).toFixed(2)}%`],
    ["永续增长 g", `${(dcf.terminalGrowth * 100).toFixed(2)}%`],
    ["预测年数", String(dcf.forecastYears)],
    ["PV(明确期 FCFF)", `${dcf.pvExplicitFcff.toFixed(2)} ¥亿`],
    ["PV(终值)", `${dcf.pvTerminal.toFixed(2)} ¥亿`],
    ["终值 / EV", `${(dcf.terminalPctEv * 100).toFixed(1)}%`],
    ["企业价值 EV", `${dcf.enterpriseValue.toFixed(2)} ¥亿`],
    ["股权价值（EV − 净债务）", `${dcf.equityValue.toFixed(2)} ¥亿`],
    ["每股价值", `${dcf.perShare.toFixed(3)} ¥/股`],
  ];
  return (
    <dl className="grid gap-2 sm:grid-cols-2" aria-label="DCF 输出明细">
      {rows.map(([term, value]) => (
        <div key={term} className="flex items-baseline justify-between gap-3 rounded-xl px-3 py-2" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }}>
          <dt className="text-[11px]" style={{ color: "var(--soft)" }}>{term}</dt>
          <dd className="num text-[12px] font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** WACC × 永续增长敏感性矩阵（每格 = 冻结引擎在该格点的每股价值输出）。 */
export function SensitivityTable({ grid }: { grid: CoreComputeResult["sensitivityGrid"] }) {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  return (
    <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="WACC 与永续增长敏感性矩阵">
      <table className="w-full min-w-[640px] border-collapse text-[11px]">
        <caption className="sr-only">{grid.valueLabel}：行 = WACC，列 = 永续增长 g；WACC ≤ g 的格点无有效解</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left" style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>
              {grid.rowLabel} \ {grid.colLabel}
            </th>
            {grid.cols.map((g, j) => (
              <th key={j} scope="col" aria-label={`永续增长 ${pct(g)}`} className="py-2 text-right" style={{ color: "var(--soft)", borderBottom: "1px solid var(--border)" }}>
                {pct(g)}{j === grid.baseColIndex ? "（基准）" : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((wacc, i) => (
            <tr key={i}>
              <th scope="row" className="py-2 pr-3 text-left font-semibold" style={{ borderBottom: "1px solid var(--border-soft)", color: "var(--soft)" }}>
                {pct(wacc)}{i === grid.baseRowIndex ? "（基准）" : ""}
              </th>
              {grid.values[i].map((value, j) => (
                <td
                  key={j}
                  className="num py-2 pr-3 text-right"
                  style={{
                    borderBottom: "1px solid var(--border-soft)",
                    ...(i === grid.baseRowIndex && j === grid.baseColIndex ? { background: "#f2f6ff", fontWeight: 600 } : {}),
                  }}
                >
                  {typeof value === "number" ? value.toFixed(3) : "无效（WACC ≤ g）"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px]" style={{ color: "var(--soft)" }}>
        每格为冻结引擎（0.9.0）在该 WACC/g 组合下的完整重执行结果（{grid.valueLabel}）；
        WACC ≤ g 时 Gordon 分母非正，无有效解，以「无效」标注而非估算。
      </p>
    </div>
  );
}

export function CoreAuditView({ result, model, version }: { result: CoreComputeResult; model: ModelMeta; version: VersionTuple }) {
  // WP-11 adapter：ComputeResult → ValuationRunResult（数值原样引用，零重算）。
  const envelope = toValuationRunResult({
    runId: "workbench-preview",
    model: model as Parameters<typeof toValuationRunResult>[0]["model"],
    result,
    version,
    context: { entityId: "valuation-model-core", currency: model.currency, unit: `${model.currency}/share` },
    extraChecks: result.checks,
    sources: result.sources.map((s) => ({
      id: s.id,
      title: s.title,
      locator: s.locator,
      accessScope: s.accessScope,
    })),
  });

  const blocked = envelope.status === "blocked";

  return (
    <section className="mt-6 rounded-2xl bg-white p-5" style={{ border: "1px solid var(--border)" }} aria-label="审计报告">
      <h2 className="mb-1 font-display text-lg font-semibold">审计报告</h2>
      <p className="mb-4 text-[11px]" style={{ color: "var(--soft)" }}>
        版本：Skill {version.skillVersion} · 引擎 {version.engineVersion} · 输入 schema {version.inputSchemaVersion} · 输出 schema {version.outputSchemaVersion}
        {version.sourceModelVersion ? ` · 源模型 ${version.sourceModelVersion}` : ""} · 摘要 {version.releaseDigest.slice(0, 19)}…
        {' '}· 币种 {envelope.summary.currency} · 单位 {envelope.summary.unit}（金额 ¥亿）
      </p>
      <AuditTabs
        label="通用估值核心审计视图"
        tabs={[
          {
            id: "summary",
            label: "摘要",
            content: (
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="估值摘要">
                {[
                  ["企业价值 EV", `${envelope.summary.enterpriseValue?.toFixed(2) ?? "—"} ¥亿`],
                  ["股权价值", `${envelope.summary.equityValue?.toFixed(2) ?? "—"} ¥亿`],
                  ["每股价值", `${envelope.summary.valuePerShare?.toFixed(3) ?? "—"} ${envelope.summary.unit}`],
                  ["运行状态", blocked ? "已阻断（存在未通过的阻断校验）" : "已完成（阻断校验全部通过）"],
                ].map(([term, value]) => (
                  <div key={term} className="rounded-xl p-3" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }}>
                    <dt className="mb-1 text-[10px] font-semibold" style={{ color: "var(--soft)" }}>{term}</dt>
                    <dd className="num text-sm font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            ),
          },
          {
            id: "statements",
            label: "预测损益与现金流",
            content: (
              <>
                {!result.schedules.income.some((row) => row.revenue !== undefined) && (
                  <p className="mb-3 rounded-xl p-3 text-[12px]" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }}>
                    statement 模式下经营科目（收入/EBIT/再投资）不可得，预测损益表不展示；下表仅 FCFF / 折现 FCFF 口径。
                  </p>
                )}
                <StatementTable rows={result.cashflow} />
              </>
            ),
          },
          {
            id: "balance-sheet",
            label: "资产负债表（构造性）",
            content: (
              <>
                <BalanceSheetTable rows={result.schedules.balance} delta={result.outputs.balanceSheetDelta} />
                <ul className="mt-3 space-y-2 text-[12px] leading-5" aria-label="日程口径限制">
                  {result.schedules.limitations.map((limitation) => (
                    <li key={limitation} className="rounded-xl p-3" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }}>
                      {limitation}
                    </li>
                  ))}
                </ul>
              </>
            ),
          },
          {
            id: "dcf",
            label: "DCF 输出",
            content: <DcfTable dcf={result.schedules.dcf} />,
          },
          {
            id: "sensitivity",
            label: "敏感性（WACC × g）",
            content: <SensitivityTable grid={result.sensitivityGrid} />,
          },
          {
            id: "checks",
            label: "校验与警告",
            content: <CheckPanel checks={envelope.checks} warnings={result.structuredWarnings} />,
          },
          {
            id: "evidence",
            label: "证据",
            content: <EvidenceTable evidence={coreEvidence(result)} />,
          },
          {
            id: "sources",
            label: "来源与限制",
            content: (
              <ul className="space-y-2 text-[12px] leading-5" aria-label="来源与限制">
                {result.sources.map((s) => (
                  <li key={s.id} className="rounded-xl p-3" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }}>
                    <b>{s.title}</b>（{s.locator}）——{s.note}
                  </li>
                ))}
                <li className="rounded-xl p-3" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }}>
                  币种 CNY；金额单位 ¥亿、股本单位亿股、每股价值单位 ¥/股。mid-year 折现 + Gordon 终值。
                  assumption 模式为假设驱动（七表模板口径）；statement 模式直接折现报表 FCFF 序列，经营科目不可得。
                  引擎为 characterization 基线（非 Excel 黄金回归），不构成投资建议。
                </li>
              </ul>
            ),
          },
        ]}
      />
    </section>
  );
}

export default function CoreWorkbench({ model, version, skillId, durableRunsEnabled }: CoreWorkbenchProps) {
  // 稳定初始化模式（WP-23 复审修复）：结果经 ModelWorkbench 的 onResult 回调在
  // 异步事件处理器中上报（不在 effect/render 中 setState，避免 react-hooks
  // set-state-in-effect 告警），仅用于外壳头部的运行状态。
  const [tracked, setTracked] = useState<ComputeResult | null>(null);
  return (
    <PlaygroundShell
      title={model.name}
      skillId={skillId}
      version={version}
      runStatus={tracked ? "succeeded" : "idle"}
    >
      <ModelWorkbench
        key={model.id}
        model={model}
        durableRunsEnabled={durableRunsEnabled}
        onResult={setTracked}
        renderAudit={(result) => (
          result ? <CoreAuditView result={result as CoreComputeResult} model={model} version={version} /> : null
        )}
      />
    </PlaygroundShell>
  );
}
