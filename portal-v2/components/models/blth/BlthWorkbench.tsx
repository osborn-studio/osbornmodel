"use client";

/**
 * WP-2A：blth-dcf 工作台（URL 保持 /models/blth-dcf）。
 *
 * 复用既有 ModelWorkbench（输入表单 / 结果可视化 / durable run / 保存提示），
 * 并接入 WP-13 共享外壳：PlaygroundShell + AuditTabs + CheckPanel + EvidenceTable。
 * 本组件（及所有 React 组件）不含任何估值公式——审计数据全部来自服务端 compute
 * 结果（WP-28 audit 层）经 WP-11 adapter 组装；版本元组由服务端页面注入，
 * 避免把 engine/registry 代码打进浏览器 bundle（黑匣子约束）。
 */
import { useEffect, useState } from "react";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";
import type { BlthComputeResult } from "@/lib/engine/models/blth-dcf/audit";
import { toValuationRunResult } from "@/lib/playground/audit-envelope";
import type { VersionTuple, EvidenceRecord } from "@/lib/playground/types";
import { PlaygroundShell } from "@/components/playground/PlaygroundShell";
import { AuditTabs } from "@/components/playground/AuditTabs";
import { CheckPanel } from "@/components/playground/CheckPanel";
import { EvidenceTable } from "@/components/playground/EvidenceTable";
import ModelWorkbench from "@/components/models/workbench/ModelWorkbench";

export interface BlthWorkbenchProps {
  model: ModelMeta;
  version: VersionTuple;
  skillId: string;
  durableRunsEnabled: boolean;
}

/** 五适应症收入贡献 → EvidenceRecord（认识状态固定为 assumption，UI 不得改标）。 */
export function contributionEvidence(result: BlthComputeResult): EvidenceRecord[] {
  return result.contributions.map((c) => ({
    id: `blth-contrib-${c.id}`,
    claim: `${c.label}（${c.region} 区）收入贡献：峰值 ${c.peakRevenue.toFixed(2)} 亿（${c.peakYear}E）`,
    value: `2034E ${c.finalYearRevenue.toFixed(2)} 亿 · 占创新药收入 ${(c.shareOfFinalYearInnovativeRevenue * 100).toFixed(1)}%`,
    unit: "¥亿",
    currency: "CNY",
    period: "2034E",
    entityScope: "blth",
    epistemicStatus: "assumption" as const,
    sourceId: result.sources[0]?.id ?? "blth-v6.38-xlsx",
    confidence: "medium" as const,
  }));
}

export function BlthAuditView({ result, model, version }: { result: BlthComputeResult; model: ModelMeta; version: VersionTuple }) {
  // WP-11 adapter：ComputeResult → ValuationRunResult（数值原样引用，零重算）。
  const envelope = toValuationRunResult({
    runId: "workbench-preview",
    model: model as Parameters<typeof toValuationRunResult>[0]["model"],
    result,
    version,
    context: { entityId: "blth", currency: model.currency, unit: `${model.currency}/share` },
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
        {' '}· 币种 {envelope.summary.currency} · 单位 {envelope.summary.unit}
      </p>
      <AuditTabs
        label="百利天恒审计视图"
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
            id: "checks",
            label: "校验与警告",
            content: <CheckPanel checks={envelope.checks} warnings={result.structuredWarnings} />,
          },
          {
            id: "contributions",
            label: "五适应症贡献",
            content: <EvidenceTable evidence={contributionEvidence(result)} />,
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
                  预测窗 2026E–2034E（9 年，mid-year 折现 + Gordon 终值）；金额单位 ¥亿，每股价值单位 ¥/股。
                  黄金锚点为回归基线，不构成投资建议。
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
 * Fix-4（复审修复）：result → 头部运行状态 的传播只允许通过 effect，不允许在
 * 子组件（ModelWorkbench）渲染期间更新父组件 state（React 会告警
 * "Cannot update a component while rendering a different component"）。
 * 该组件不渲染任何内容，只在 commit 后回传 result。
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

export default function BlthWorkbench({ model, version, skillId, durableRunsEnabled }: BlthWorkbenchProps) {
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
            {result ? <BlthAuditView result={result as BlthComputeResult} model={model} version={version} /> : null}
          </>
        )}
      />
    </PlaygroundShell>
  );
}
