"use client";

/**
 * WP-23（0.10.0）：valuation-model-core 工作台（公共 URL /models/valuation-model-core）。
 *
 * 复用既有 ModelWorkbench（输入表单 / 结果可视化 / durable run / 历史与重放入口），
 * 并接入 WP-13 共享外壳：PlaygroundShell + AuditTabs + CheckPanel + EvidenceTable。
 * 本组件（及所有 React 组件）不含任何估值公式——真·三表日程（损益/资产负债/
 * 现金流量）、DCF 明细与 WACC×g 敏感性矩阵全部来自服务端 compute 的 0.10.0
 * 版本化输出（进入 outputHash）；版本元组由服务端页面注入，避免把 engine/
 * registry 代码打进浏览器 bundle（黑匣子约束）。
 */
import { useState } from "react";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";
import type { CoreComputeResult, CoreSensitivityGrid } from "@/lib/engine/models/valuation-model-core/audit";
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
  /** 服务端以发布默认向量预算的初始结果（页面注入；挂载零 fetch）。 */
  initialResult?: ComputeResult | null;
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

const th = { color: "var(--soft)", borderBottom: "1px solid var(--border)" } as const;
const td = { borderBottom: "1px solid var(--border-soft)" } as const;

/** 预测损益表 + 折现明细（两种模式均含经营科目；数值全部为引擎日程引用）。 */
export function StatementTable({ rows }: { rows: CoreComputeResult["schedules"]["income"] }) {
  const columns = [
    { key: "revenue", label: "收入" },
    { key: "ebit", label: "EBIT" },
    { key: "nopat", label: "NOPAT（=净利）" },
    { key: "da", label: "D&A" },
    { key: "capex", label: "CapEx" },
    { key: "deltaWc", label: "ΔWC" },
    { key: "fcff", label: "FCFF" },
  ] as const;
  return (
    <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="预测损益表与经营科目">
      <table className="w-full min-w-[720px] border-collapse text-[11px]">
        <caption className="sr-only">预测期损益表与经营科目（无杠杆口径，金额单位 ¥亿）</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left" style={th}>年度</th>
            {columns.map((col) => (
              <th key={col.key} scope="col" className="py-2 text-right" style={th}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td className="num py-2 pr-3 text-left" style={td}>{row.label}</td>
              {columns.map((col) => (
                <td key={col.key} className="num py-2 pr-3 text-right" style={td}>
                  {typeof row[col.key] === "number" ? (row[col.key] as number).toFixed(2) : "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px]" style={{ color: "var(--soft)" }}>
        无杠杆口径：NI = NOPAT = EBIT×(1−税率)，不含利息费用与税盾。
      </p>
    </div>
  );
}

/**
 * 预测资产负债表（引擎显式 roll-forward：现金 / PP&E / 营运资本资产侧与
 * 债务 / 留存收益权益侧独立累计后配平）。数值全部来自 result.schedules.balance。
 */
export function BalanceSheetTable({ rows, delta }: { rows: CoreComputeResult["schedules"]["balance"]; delta: number }) {
  const columns = [
    { key: "cash", label: "现金" },
    { key: "ppe", label: "PP&E" },
    { key: "workingCapital", label: "营运资本" },
    { key: "assets", label: "资产合计" },
    { key: "debt", label: "债务（含循环贷记）" },
    { key: "equity", label: "权益（留存收益滚存）" },
    { key: "liabilitiesAndEquity", label: "负债 + 权益合计" },
    { key: "delta", label: "配平偏差" },
  ] as const;
  return (
    <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="预测资产负债表（显式 roll-forward）">
      <table className="w-full min-w-[840px] border-collapse text-[11px]">
        <caption className="sr-only">预测期资产负债表：现金+PP&E+营运资本 与 债务+权益 独立累计（金额单位 ¥亿）</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left" style={th}>年度</th>
            {columns.map((col) => (
              <th key={col.key} scope="col" className="py-2 text-right" style={th}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.year}>
              <td className="num py-2 pr-3 text-left" style={td}>{row.year}</td>
              {columns.map((col) => (
                <td key={col.key} className="num py-2 pr-3 text-right" style={td}>
                  {typeof row[col.key] === "number" ? (row[col.key] as number).toFixed(2) : "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px]" style={{ color: "var(--soft)" }}>
        逐行配平：PP&E = 上期 + CapEx − D&A；营运资本 = 上期 + ΔWC；权益 = 上期 + NI；现金 = 上期 + FCFF + 循环贷记 − 扫偿；
        债务 = 上期 + 循环贷记 − 扫偿。期末配平偏差 {delta.toFixed(9)}（引擎独立计算资产侧与负债权益侧后相减）。
      </p>
    </div>
  );
}

/** 预测现金流量表（引擎 roll-forward 引用：经营/投资/融资三段与现金桥）。 */
export function CashFlowTable({ rows }: { rows: CoreComputeResult["schedules"]["cashFlow"] }) {
  const columns = [
    { key: "netIncome", label: "净利（NOPAT）" },
    { key: "da", label: "+ D&A" },
    { key: "deltaWc", label: "− ΔWC" },
    { key: "capex", label: "− CapEx" },
    { key: "fcff", label: "= FCFF" },
    { key: "revolverDraw", label: "循环贷记提取" },
    { key: "cashSweep", label: "现金扫偿" },
    { key: "netChangeInCash", label: "现金净变动" },
    { key: "endingCash", label: "期末现金" },
  ] as const;
  return (
    <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="预测现金流量表">
      <table className="w-full min-w-[900px] border-collapse text-[11px]">
        <caption className="sr-only">预测期现金流量表（无杠杆经营现金流 + 显式融资，金额单位 ¥亿）</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left" style={th}>年度</th>
            {columns.map((col) => (
              <th key={col.key} scope="col" className="py-2 text-right" style={th}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.year}>
              <td className="num py-2 pr-3 text-left" style={td}>{row.year}</td>
              {columns.map((col) => (
                <td key={col.key} className="num py-2 pr-3 text-right" style={td}>
                  {typeof row[col.key] === "number" ? (row[col.key] as number).toFixed(2) : "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px]" style={{ color: "var(--soft)" }}>
        现金桥：期末现金 = 期初现金 + ΣFCFF + Σ循环贷记 − Σ扫偿（引擎 cashBridgeDelta 独立复核，残差须为 0）。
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

/** WACC × 永续增长敏感性矩阵（0.10.0 版本化输出；每格 = 引擎 DCF 重算每股价值）。 */
export function SensitivityTable({ grid }: { grid: CoreSensitivityGrid }) {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const baseRowIndex = grid.baseRowIndex ?? -1;
  const baseColIndex = grid.baseColIndex ?? -1;
  return (
    <div className="overflow-x-auto thin-scroll" tabIndex={0} aria-label="WACC 与永续增长敏感性矩阵">
      <table className="w-full min-w-[640px] border-collapse text-[11px]">
        <caption className="sr-only">{grid.valueLabel ?? grid.title}：行 = WACC，列 = 永续增长 g；WACC ≤ g 的格点无有效解</caption>
        <thead>
          <tr>
            <th scope="col" className="py-2 text-left" style={th}>
              {grid.rowLabel} \ {grid.colLabel}
            </th>
            {grid.cols.map((g, j) => (
              <th key={j} scope="col" aria-label={`永续增长 ${pct(g)}`} className="py-2 text-right" style={th}>
                {pct(g)}{j === baseColIndex ? "（基准）" : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((wacc, i) => (
            <tr key={i}>
              <th scope="row" className="py-2 pr-3 text-left font-semibold" style={{ ...td, color: "var(--soft)" }}>
                {pct(wacc)}{i === baseRowIndex ? "（基准）" : ""}
              </th>
              {grid.values[i].map((value, j) => (
                <td
                  key={j}
                  className="num py-2 pr-3 text-right"
                  style={{
                    ...td,
                    ...(i === baseRowIndex && j === baseColIndex ? { background: "#f2f6ff", fontWeight: 600 } : {}),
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
        每格为引擎（0.10.0）在同一 FCFF 序列上以该 WACC/g 组合重算的{grid.valueLabel ?? "结果"}；
        网格坐标被约束在声明的 WACC/g 输入边界内；WACC ≤ g 时 Gordon 分母非正，无有效解，以「无效」标注而非估算。
      </p>
    </div>
  );
}

export function CoreAuditView({ result, model, version }: { result: CoreComputeResult; model: ModelMeta; version: VersionTuple }) {
  // WP-11 adapter：ComputeResult → ValuationRunResult（数值原样引用，零重算）。
  // Core 本地可空 sensitivity 对共享 ComputeResult 面做恒等收窄（运行时值不变）。
  const envelope = toValuationRunResult({
    runId: "workbench-preview",
    model: model as Parameters<typeof toValuationRunResult>[0]["model"],
    result: result as unknown as Parameters<typeof toValuationRunResult>[0]["result"],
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
                  ["期末现金", `${result.outputs.endingCash?.toFixed(2) ?? "—"} ¥亿`],
                  ["三表配平偏差", `${result.outputs.balanceSheetDelta}`],
                  ["现金桥偏差", `${result.outputs.cashBridgeDelta}`],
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
            label: "预测损益表",
            content: <StatementTable rows={result.schedules.income} />,
          },
          {
            id: "balance-sheet",
            label: "资产负债表（roll-forward）",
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
            id: "cash-flow",
            label: "现金流量表",
            content: <CashFlowTable rows={result.schedules.cashFlow} />,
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
                  assumption 模式为假设驱动（七表模板口径）；statement 模式提交六个报表序列并经勾稽校验后输出同一套三表。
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

export default function CoreWorkbench({ model, version, skillId, initialResult = null, durableRunsEnabled }: CoreWorkbenchProps) {
  // 稳定初始化模式（WP-23 第三轮修复）：初始结果由服务端预算注入（state 初始化），
  // 后续结果仅在用户显式「重算」事件的回调中上报（无 effect 驱动的 setState）。
  const [tracked, setTracked] = useState<ComputeResult | null>(initialResult);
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
        initialResult={initialResult}
        durableRunsEnabled={durableRunsEnabled}
        onResult={setTracked}
        renderAudit={(result) => (
          result ? <CoreAuditView result={result as unknown as CoreComputeResult} model={model} version={version} /> : null
        )}
      />
    </PlaygroundShell>
  );
}
