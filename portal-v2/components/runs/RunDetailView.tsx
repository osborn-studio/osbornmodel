"use client";

import Link from "next/link";
import { RunActions } from "./RunActions";
import { useEffect, useState } from "react";
import type { RunDetail } from "@/lib/runs/history";
import { financeLabModel, financeLabRunLink, financeLabActionLabel } from '@/lib/runs/finance-lab-routing';

function Evidence({ title, value }: { title: string; value: unknown }) {
  return (
    <details className="rounded-xl border border-[var(--border)] bg-white" open={title === "输出结果"}>
      <summary className="cursor-pointer px-4 py-3 text-[12px] font-semibold text-[var(--navy)]">{title}</summary>
      <pre className="thin-scroll max-h-[360px] overflow-auto border-t border-[var(--border-soft)] p-4 text-[11px] leading-5 text-[#33425b]">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

export function RunDetailView({ runId, admin, replayEnabled, eventsEnabled = false }: { runId: string; admin: boolean; replayEnabled: boolean; eventsEnabled?: boolean }) {
  const [run, setRun] = useState<RunDetail | null>(null);
  const [financeLab, setFinanceLab] = useState<ReturnType<typeof financeLabModel>>(undefined);
  const [error, setError] = useState("");
  const [replaying, setReplaying] = useState(false);
  const [replayRunId, setReplayRunId] = useState<string | null>(null);

  useEffect(() => {
    const purpose = admin ? "?purposeCode=reproducibility_audit" : "";
    fetch(`/api/runs/${runId}${purpose}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.error ?? "运行详情加载失败");
        if (body?.financeLab) {
          const candidate = financeLabModel(body.financeLab.modelId);
          if (!candidate || candidate.skillId !== body.financeLab.skillId) throw new Error('运行详情响应不完整');
          setFinanceLab(candidate); return;
        }
        setRun(body.run);
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "运行详情加载失败"));
  }, [admin, runId]);

  async function replay() {
    setReplaying(true);
    setError("");
    try {
      const response = await fetch(`/api/runs/${runId}/replay`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idempotencyKey: `replay:${crypto.randomUUID()}` }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        if (body?.runId) setReplayRunId(body.runId);
        throw new Error(body?.error ?? "重放失败");
      }
      setReplayRunId(body.runId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "重放失败");
    } finally {
      setReplaying(false);
    }
  }

  if (error && !run) return <p role="alert" className="rounded-lg border border-[#f0c8cd] bg-[#fff4f5] p-3 text-[12px] text-[var(--negative)]">{error}</p>;
  if (financeLab) return <section className="rounded-xl border border-[var(--border)] bg-white p-4"><h1 className="text-[22px] font-semibold">{financeLab.name}</h1><p className="my-3 text-sm">此候选运行使用独立的输入与结果合同。请在实验室读取并核验保留证据；不会通过通用重放或导出接口处理。</p><Link className="font-semibold underline" href={financeLabRunLink({ id: runId, modelId: financeLab.id })!}>{financeLabActionLabel(financeLab.kind)}</Link></section>;
  if (!run) return <p className="text-[12px] text-[var(--muted)]">加载运行证据…</p>;

  return (
    <div className="grid gap-3">
      <section className="rounded-xl border border-[var(--border)] bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">{run.modelName}</h1>
            <p className="num mt-1 text-[11px] text-[var(--soft)]">{run.modelId} · v{run.modelVersion} · {run.id}</p>
          </div>
          {!admin && replayEnabled && run.status === "succeeded" && (
            <button type="button" onClick={() => void replay()} disabled={replaying} className="rounded-lg bg-[var(--navy)] px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-50">
              {replaying ? "断网重放中…" : "按原版本重放"}
            </button>
          )}
        </div>
        <div className="mt-3 grid gap-2 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
          <span>状态：{run.status === "succeeded" ? "成功" : "失败"}</span>
          <span>版本状态：{run.versionStatus}</span>
          <span>来源完整性：{run.provenanceStatus}</span>
          <span>重放：{run.replayResult}</span>
        </div>
        {run.replayResult === "drifted" && <p className="mt-3 rounded-lg bg-[#fff4f5] p-2 text-[12px] text-[var(--negative)]">重放结果与保存结果不一致；历史真值未被覆盖。</p>}
        {run.replayResult === "unavailable" && <p className="mt-3 rounded-lg bg-[#fff4f5] p-2 text-[12px] text-[var(--negative)]">不可重放：{run.replayUnavailableReason}</p>}
        {error && <p role="alert" className="mt-3 text-[12px] text-[var(--negative)]">{error}</p>}
        {replayRunId && <p className="mt-3 text-[12px] text-[var(--positive)]">重放证据已保存：<Link className="font-semibold underline" href={`/history/runs/${replayRunId}`}>查看新运行</Link></p>}
      </section>

      {!admin && eventsEnabled && <RunActions runId={run.id} canExport={run.status === "succeeded"} />}
      <Evidence title="提交输入" value={run.submittedInput} />
      <Evidence title="有效输入与默认值" value={{ effectiveInput: run.effectiveInput, defaultsApplied: run.defaultsApplied }} />
      <Evidence title="输出结果" value={run.result} />
      <Evidence title="计算配置" value={run.effectiveConfig} />
      <Evidence title="来源与缺失项" value={{ status: run.provenanceStatus, missing: run.missingProvenance }} />
      <Evidence title="哈希证据" value={run.hashes} />
      <Evidence title="部署与运行时" value={run.runtimeManifest} />
      {run.replayDiff.length > 0 && <Evidence title="重放字段差异（JSON Pointer）" value={run.replayDiff} />}
      {run.errorCode && <Evidence title="安全错误证据" value={{ code: run.errorCode, stage: run.errorStage, message: run.safeErrorMessage }} />}
    </div>
  );
}
