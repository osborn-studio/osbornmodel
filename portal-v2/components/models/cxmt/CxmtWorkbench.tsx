"use client";

/**
 * WP-27：cxmt-double-band 工作台（/models/cxmt-double-band）。
 *
 * 复用 ModelWorkbench（输入表单/结果可视化/重算）与共享外壳
 * PlaygroundShell + AuditTabs + CheckPanel + EvidenceTable。本组件（及所有
 * React 组件）不含任何估值公式——双路径数值、band、检查、警告与 provenance
 * 全部来自服务端 compute 结果（WP-25 引擎）经引用组装，零重算。
 *
 * 展示约束（规格 §8.2 / WP-27）：
 *  - 周期路径与范式路径分别独立成卡/成表，永不折叠为加权平均；
 *  - band 明示 ordered-envelope-v1 规则与 lower/upper 端点；
 *  - 两条 FCFF/PV 行系逐期间并排展示；
 *  - 源 BS / WACC 带外失败以非阻断警告显式可见；
 *  - provenance 源文件 sha256、已知限制与「不构成投资建议」明示；
 *  - 零算术推导（WP-27 复审修复）：净负债/总股本/现价/单位/期间/折现惯例全部
 *    渲染适配器回显的 workbenchContext 原值，绝不在 JSX 中由 EV/股权价值推导；
 *  - 历史公式版本数值锚点被 workbenchKnownLimits 投影排除，任何渲染位置
 *    （含文案/注释）都不出现历史锚点数字。
 */
import { useState } from "react";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";
import type { CxmtWorkbenchResult, CxmtWorkbenchDisplay } from "@/lib/engine/models/cxmt-double-band/model";
import { toValuationRunResult } from "@/lib/playground/audit-envelope";
import type { VersionTuple, EvidenceRecord } from "@/lib/playground/types";
import { PlaygroundShell } from "@/components/playground/PlaygroundShell";
import { AuditTabs } from "@/components/playground/AuditTabs";
import { CheckPanel } from "@/components/playground/CheckPanel";
import { EvidenceTable } from "@/components/playground/EvidenceTable";
import ModelWorkbench from "@/components/models/workbench/ModelWorkbench";

export interface CxmtWorkbenchProps {
  model: ModelMeta;
  version: VersionTuple;
  skillId: string;
  /** 服务端以 canonical 默认向量预算的初始结果（页面注入；挂载零 fetch）。 */
  initialResult?: ComputeResult | null;
  durableRunsEnabled: boolean;
}

const fmt2 = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n.toFixed(2) : "—");
const fmt3 = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? n.toFixed(3) : "—");

function StatCard({ term, value, accent }: { term: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl p-3" style={{ background: "#f7f8fa", border: `1px solid ${accent ? "var(--gold)" : "var(--border)"}` }} data-stat={term}>
      <div className="mb-1 text-[10px] font-semibold" style={{ color: "var(--soft)" }}>{term}</div>
      <div className="num text-sm font-semibold">{value}</div>
    </div>
  );
}

/** 双路径估值卡（周期 / 范式 各自独立，无加权平均；展示串全部来自适配器 display 投影）。 */
function PathCard({
  label,
  display,
}: {
  label: string;
  display: CxmtWorkbenchDisplay["cycle"];
}) {
  return (
    <section className="rounded-2xl bg-white p-4" style={{ border: "1px solid var(--border)" }} aria-label={`${label}估值`}>
      <h3 className="mb-3 font-display text-base font-semibold">{label}</h3>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard term="每股价值" value={display.perShare} accent />
        <StatCard term="企业价值 EV" value={display.enterpriseValue} />
        <StatCard term="股权价值" value={display.equityValue} />
        <StatCard term="终值占 EV" value={display.terminalShareOfEv} />
        <StatCard term="路径 WACC" value={display.wacc} />
        <StatCard term="路径永续增长 g" value={display.g} />
      </dl>
    </section>
  );
}

/**
 * 审计上下文构建（pure helper）：toValuationRunResult 消费的 context 只能
 * 由此函数从适配器回显的 workbenchContext 派生；组件不得内联拼装，杜绝
 * 硬编码实体身份/币种/单位。
 */
export function buildCxmtAuditContext(result: CxmtWorkbenchResult): {
  entityId: string;
  currency: string;
  unit: string;
} {
  return {
    entityId: result.workbenchContext.entityId,
    currency: result.workbenchContext.currency,
    unit: result.workbenchContext.unitPerShareEvidence,
  };
}

/** 逐期间 FCFF/PV 表：两条路径的独立行系并排展示（表头单位串来自 display 投影）。 */
export function SeriesTable({ result }: { result: CxmtWorkbenchResult }) {
  // 期间标签唯一来源：workbenchContext.periods（copy-safe），按行位索引；
  // 永不回退 row.label。periods 与 cashflow 行数必须严格相等：任一方向
  // （更短或更长）的不匹配都 fail-closed——渲染显式可访问告警并抑制表格，
  // 绝不忽略多余期间、绝不回退引擎行标签。
  const periodLabels: readonly string[] = result.workbenchContext.periods;
  if (periodLabels.length !== result.cashflow.length) {
    return (
      <div
        role="alert"
        aria-label="workbenchContext.periods 与 cashflow 行数不一致"
        className="rounded-2xl p-4"
        style={{ border: "1px solid #d33", background: "#fdf0f0" }}
        data-periods-length={periodLabels.length}
        data-cashflow-length={result.cashflow.length}
      >
        <p className="text-[12px] font-semibold">期间序列不匹配（fail-closed，表格已抑制）</p>
        <p className="mt-1 text-[12px] leading-5">
          workbenchContext.periods 长度（{periodLabels.length}）与 cashflow 行数（{result.cashflow.length}）不一致；
          序列表已抑制渲染，不回退引擎行标签，也不忽略任何期间。
        </p>
      </div>
    );
  }
  return (
    <div className="overflow-x-auto" aria-label="双路径 FCFF 与 PV 序列">
      <table className="w-full min-w-[560px] text-left text-[11px]">
        <thead>
          <tr className="border-b" style={{ borderColor: "var(--border)" }}>
            <th className="py-2 pr-3 font-semibold">{result.workbenchDisplay.series.periodHeader}</th>
            <th className="py-2 pr-3 font-semibold">{result.workbenchDisplay.series.cycleFcffHeader}</th>
            <th className="py-2 pr-3 font-semibold">{result.workbenchDisplay.series.cyclePvHeader}</th>
            <th className="py-2 pr-3 font-semibold">{result.workbenchDisplay.series.paradigmFcffHeader}</th>
            <th className="py-2 font-semibold">{result.workbenchDisplay.series.paradigmPvHeader}</th>
          </tr>
        </thead>
        <tbody className="num">
          {result.cashflow.map((row, index) => (
            <tr key={String(row.date)} className="border-b" style={{ borderColor: "var(--border)" }}>
              <td className="py-1.5 pr-3">{periodLabels[index]}</td>
              <td className="py-1.5 pr-3">{fmt2(row.cycleFcff)}</td>
              <td className="py-1.5 pr-3">{fmt2(row.cyclePv)}</td>
              <td className="py-1.5 pr-3">{fmt2(row.paradigmFcff)}</td>
              <td className="py-1.5">{fmt2(row.paradigmPv)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * provenance / 资本结构 → EvidenceRecord（认识状态固定，UI 不得改标）。
 * 单位/币种/期间全部读取 workbenchContext 回显（copy-safe），不自嵌常量。
 */
export function cxmtEvidence(result: CxmtWorkbenchResult): EvidenceRecord[] {
  const ctx = result.workbenchContext;
  return [
    {
      id: "cxmt-band-lower",
      claim: `ordered-envelope-v1 区间下限 = ${fmt3(result.confirmedBand.lower)} ${ctx.unitPerShare}（两条路径每股价值的排序小值）`,
      value: `${fmt3(result.confirmedBand.lower)} ${ctx.unitPerShare}`,
      unit: ctx.unitPerShareEvidence,
      currency: ctx.currency,
      period: ctx.periodLabel,
      entityScope: ctx.entityScope,
      epistemicStatus: "assumption" as const,
      sourceId: result.provenance.sourceFiles[0]?.file ?? "cxmt-financial-model-v7.4.xlsx",
      confidence: "medium" as const,
    },
    {
      id: "cxmt-band-upper",
      claim: `ordered-envelope-v1 区间上限 = ${fmt3(result.confirmedBand.upper)} ${ctx.unitPerShare}（两条路径每股价值的排序大值）`,
      value: `${fmt3(result.confirmedBand.upper)} ${ctx.unitPerShare}`,
      unit: ctx.unitPerShareEvidence,
      currency: ctx.currency,
      period: ctx.periodLabel,
      entityScope: ctx.entityScope,
      epistemicStatus: "assumption" as const,
      sourceId: result.provenance.sourceFiles[0]?.file ?? "cxmt-financial-model-v7.4.xlsx",
      confidence: "medium" as const,
    },
  ];
}

export function CxmtAuditView({ result, model, version }: { result: CxmtWorkbenchResult; model: ModelMeta; version: VersionTuple }) {
  // 审计上下文唯一来源：buildCxmtAuditContext（pure helper，读取回显的
  // workbenchContext），不自嵌常量。
  const auditContext = buildCxmtAuditContext(result);
  const envelope = toValuationRunResult({
    runId: "workbench-preview",
    model: model as Parameters<typeof toValuationRunResult>[0]["model"],
    result,
    version,
    context: auditContext,
    extraChecks: result.checks,
    // 共享推导（WP-27 复审修复）：envelope 直接消费适配器 result.sources（由
    // 不可变 provenance 派生，深冻结；envelope 仅读取），durable 持久化的
    // sourceReferences 同源。此处展开为普通数组以匹配 envelope 的可变签名。
    sources: [...result.sources],
  });
  const blocked = envelope.status === "blocked";

  return (
    <section className="mt-6 space-y-5">
      {/* 非阻断源警告横幅：源 BS 未配平 / WACC 带外必须显式可见。 */}
      {result.structuredWarnings.length > 0 && (
        <div className="rounded-2xl p-4" style={{ border: "1px solid #e0c97f", background: "#fdf8ec" }} role="alert" aria-label="源警告（非阻断）">
          <p className="mb-2 text-[12px] font-semibold">源警告（非阻断，不拦截运行）</p>
          <ul className="space-y-1 text-[12px] leading-5">
            {result.structuredWarnings.map((w) => (
              <li key={w.code}>[{w.code}] {w.message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 排序包络区间：lower/upper 端点与规则明示；禁止加权平均。 */}
      <section className="rounded-2xl bg-white p-4" style={{ border: "1px solid var(--gold)" }} aria-label="估值区间">
        <h3 className="mb-3 font-display text-base font-semibold">确认估值区间（{result.confirmedBand.rule}）</h3>
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard term="区间下限 lower" value={result.workbenchDisplay.band.lower} accent />
          <StatCard term="区间上限 upper" value={result.workbenchDisplay.band.upper} accent />
          <StatCard term="区间规则" value={result.confirmedBand.rule} />
          <StatCard term="输出哈希" value={`${result.outputHash.slice(0, 16)}…`} />
        </dl>
        <p className="mt-3 text-[11px]" style={{ color: "var(--soft)" }}>
          区间端点就是两条路径的每股价值本身（排序包络）；本工作台不产生、不展示任何加权平均。历史公式版本锚点已排除，仅展示当前两条路径的活值与区间。
        </p>
      </section>

      {/* 两条独立路径：并排两张卡，窄屏纵向堆叠（保持路径可区分）。 */}
      <div className="grid gap-4 xl:grid-cols-2">
        <PathCard
          label="周期路径（DCF_Valuation）"
          display={result.workbenchDisplay.cycle}
        />
        <PathCard
          label="范式路径（Paradigm_Band）"
          display={result.workbenchDisplay.paradigm}
        />
      </div>

      {/* 共享资本结构（两条路径共用；渲染适配器回显/预格式化原值，零推导）。 */}
      <section className="rounded-2xl bg-white p-4" style={{ border: "1px solid var(--border)" }} aria-label="共享资本结构">
        <h3 className="mb-3 font-display text-base font-semibold">共享资本结构（两条路径共用）</h3>
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard term="净负债" value={result.workbenchDisplay.capitalStructure.netDebt} />
          <StatCard term="总股本" value={result.workbenchDisplay.capitalStructure.shares} />
          <StatCard term="现价" value={result.workbenchDisplay.capitalStructure.currentPrice} />
          <StatCard term="折现惯例" value={result.workbenchDisplay.capitalStructure.discountConvention} />
          <StatCard term="币种 / 单位" value={result.workbenchDisplay.capitalStructure.currencyAndUnits} />
          <StatCard term="预测期间" value={result.workbenchDisplay.capitalStructure.periods} />
          <StatCard term="引擎版本" value={result.engineVersion} />
        </dl>
      </section>

      {/* 来源与 provenance（始终可见，不折叠进 tab）：源文件 sha256 校验和。 */}
      <section className="rounded-2xl bg-white p-4" style={{ border: "1px solid var(--border)" }} aria-label="来源与 provenance">
        <h3 className="mb-3 font-display text-base font-semibold">来源与 Provenance</h3>
        <ul className="space-y-2 text-[12px] leading-5">
          {result.provenance.sourceFiles.map((f) => (
            <li key={f.file} className="rounded-xl p-3" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }}>
              <b>{f.file}</b> — sha256 <code className="num break-all">{f.sha256}</code>
            </li>
          ))}
          <li className="rounded-xl p-3" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }}>
            fixture：{result.provenance.fixture_kind}（schema {result.provenance.schema}）；canonical 位置 {result.provenance.canonicalLocation}；提取脚本 {result.provenance.extractionScript} v{result.provenance.extractionVersion}。
          </li>
        </ul>
      </section>

      <AuditTabs
        label="长鑫双区间审计视图"
        tabs={[
          {
            id: "summary",
            label: "摘要",
            content: (
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="估值摘要">
                {[
                  ["周期路径每股", result.workbenchDisplay.cycle.perShare],
                  ["范式路径每股", result.workbenchDisplay.paradigm.perShare],
                  ["区间 lower / upper", `${result.workbenchDisplay.band.lower} / ${result.workbenchDisplay.band.upper}`],
                  ["运行状态", blocked ? "已阻断（阻断校验未全部通过）" : "已完成（阻断校验全部通过）"],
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
            id: "checks",
            label: "校验与警告",
            content: <CheckPanel checks={envelope.checks} warnings={result.structuredWarnings} />,
          },
          {
            id: "series",
            label: "双路径 FCFF/PV 序列",
            content: <SeriesTable result={result} />,
          },
          {
            id: "evidence",
            label: "区间证据",
            content: <EvidenceTable evidence={cxmtEvidence(result)} />,
          },
          {
            id: "sources",
            label: "来源 / 限制 / 免责",
            content: (
              <div className="space-y-3 text-[12px] leading-5">
                <div className="rounded-xl p-3" style={{ background: "#f7f8fa", border: "1px solid var(--border)" }} aria-label="已知限制">
                  <b>已知限制</b>
                  <ul className="mt-1 list-disc pl-4">
                    {result.workbenchKnownLimits.map((l) => <li key={l}>{l}</li>)}
                  </ul>
                </div>
                <p className="rounded-xl p-3" style={{ border: "1px solid var(--border)" }}>
                  本页输出为引擎确定性重放，黄金锚点为回归基线，<b>不构成投资建议</b>。源文件 sha256 校验和见上方「来源与 Provenance」区。
                </p>
              </div>
            ),
          },
        ]}
      />
    </section>
  );
}

/**
 * 稳定初始化模式（与 BlthWorkbench 同一约定）：初始结果由服务端预算并注入
 * state 初始化——挂载零 fetch / 零 durable run；重算只在用户显式事件回调中
 * 更新头部运行状态。
 */
export default function CxmtWorkbench({ model, version, skillId, initialResult = null, durableRunsEnabled }: CxmtWorkbenchProps) {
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
          result ? <CxmtAuditView result={result as CxmtWorkbenchResult} model={model} version={version} /> : null
        )}
      />
    </PlaygroundShell>
  );
}
