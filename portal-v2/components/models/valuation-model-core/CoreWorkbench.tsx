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
import { useEffect, useState } from "react";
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

export function StatementTable({ rows }: { rows: CoreComputeResult["cashflow"] }) {
  const hasOperating = rows.some((row) => row.revenue !== undefined);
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
            label: "预测报表与现金流",
            content: <StatementTable rows={result.cashflow} />,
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

/**
 * result → 头部运行状态的传播只允许通过 effect，不允许在子组件渲染期间更新
 * 父组件 state（与 BlthWorkbench 同一约束）。
 */
function ResultTracker({
  result,
  onResult,
}: {
  result: ComputeResult | null;
  onResult: (result: ComputeResult | null) => void;
}) {
  useEffect(() => {
    onResult(result);
  }, [result, onResult]);
  return null;
}

export default function CoreWorkbench({ model, version, skillId, durableRunsEnabled }: CoreWorkbenchProps) {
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
        renderAudit={(result) => (
          <>
            <ResultTracker result={result} onResult={setTracked} />
            {result ? <CoreAuditView result={result as CoreComputeResult} model={model} version={version} /> : null}
          </>
        )}
      />
    </PlaygroundShell>
  );
}
