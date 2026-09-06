"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { RunListItem } from "@/lib/runs/history";
import { financeLabModel, financeLabRunLink, financeLabActionLabel } from '@/lib/runs/finance-lab-routing';

const STATUS: Record<string, string> = { succeeded: "成功", failed: "失败" };
const REPLAY: Record<string, string> = {
  not_requested: "未重放",
  identical: "完全一致",
  drifted: "发现漂移",
  unavailable: "不可重放",
};

function summary(item: RunListItem): string {
  if (financeLabModel(item.modelId)) return '候选运行记录 · 在实验室核验保留输入、结果与来源';
  if (!item.resultDisplaySummary) return item.status === "failed" ? "运行失败（详情中有安全错误码）" : "无摘要";
  return Object.entries(item.resultDisplaySummary).slice(0, 3)
    .map(([key, value]) => `${key} ${Number(value).toLocaleString("zh-CN", { maximumFractionDigits: 4 })}`)
    .join(" · ");
}

export function RunHistory({
  models,
  admin,
}: {
  models: Array<{ id: string; name: string }>;
  admin: boolean;
}) {
  const [items, setItems] = useState<RunListItem[]>([]);
  const [modelId, setModelId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function load(next: string | null, append: boolean) {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (modelId) params.set("modelId", modelId);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (next) params.set("cursor", next);
    if (admin) params.set("purposeCode", "reproducibility_audit");
    try {
      const response = await fetch(`/api/runs?${params.toString()}`, { cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? "运行历史加载失败");
      setItems((previous) => append ? [...previous, ...(body.items ?? [])] : (body.items ?? []));
      setCursor(body.nextCursor ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "运行历史加载失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(null, false); }, 0);
    // Initial fetch only. Filters are submitted explicitly to avoid a request per keystroke.
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section aria-labelledby="run-history-heading">
      <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border border-[var(--border)] bg-white p-3">
        <label className="grid gap-1 text-[11px] text-[var(--muted)]">
          模型
          <select value={modelId} onChange={(event) => setModelId(event.target.value)} className="rounded-lg border border-[var(--border)] bg-white px-2 py-2 text-[12px] text-[var(--ink)]">
            <option value="">全部模型</option>
            {models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-[11px] text-[var(--muted)]">
          从
          <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="rounded-lg border border-[var(--border)] px-2 py-1.5 text-[12px]" />
        </label>
        <label className="grid gap-1 text-[11px] text-[var(--muted)]">
          到
          <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="rounded-lg border border-[var(--border)] px-2 py-1.5 text-[12px]" />
        </label>
        <button type="button" onClick={() => void load(null, false)} disabled={loading} className="rounded-lg bg-[var(--navy)] px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-50">
          筛选
        </button>
      </div>

      {admin && <p className="mb-3 rounded-lg border border-[#e8ddc4] bg-[#f6eed8] px-3 py-2 text-[12px] text-[#7a5a17]">管理员审计视图 · 每次列表与详情读取均写入用途审计</p>}
      {error && <p role="alert" className="mb-3 rounded-lg border border-[#f0c8cd] bg-[#fff4f5] px-3 py-2 text-[12px] text-[var(--negative)]">{error}</p>}
      <div className="grid gap-2">
        {items.map((item) => (
          <Link key={item.id} href={financeLabRunLink(item) ?? `/history/runs/${item.id}`} className="block rounded-xl border border-[var(--border)] bg-white p-3 transition hover:border-[#b8c8df] hover:shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-[13px] text-[var(--navy)]">{financeLabModel(item.modelId)?.name ?? item.modelName} <span className="num text-[11px] font-normal text-[var(--soft)]">v{item.modelVersion}</span></div>
              <time className="num text-[11px] text-[var(--soft)]">{new Date(item.createdAt).toLocaleString("zh-CN")}</time>
            </div>
            <p className="mt-1 truncate text-[12px] text-[var(--muted)]">{summary(item)}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-[10.5px]">
              <span className={item.status === "succeeded" ? "pos" : "neg"}>{STATUS[item.status]}</span>
              <span className="text-[var(--muted)]">来源：{financeLabModel(item.modelId) ? '请在实验室核验保留证据' : item.provenanceStatus === "not_applicable" ? "本地确定性模型（无需外部来源）" : item.provenanceStatus}</span>
              <span className={item.replayResult === "drifted" || item.replayResult === "unavailable" ? "neg" : "text-[var(--muted)]"}>{financeLabModel(item.modelId) ? financeLabActionLabel(financeLabModel(item.modelId)!.kind) : REPLAY[item.replayResult]}</span>
              {admin && <span className="num text-[var(--soft)]">用户 {item.userId.slice(0, 8)}…</span>}
            </div>
          </Link>
        ))}
      </div>
      {!loading && items.length === 0 && <p className="py-8 text-center text-[12px] text-[var(--soft)]">暂无可复现运行记录</p>}
      {cursor && (
        <button type="button" onClick={() => void load(cursor, true)} disabled={loading} className="mt-3 w-full rounded-lg border border-[var(--border)] bg-white py-2 text-[12px] font-semibold text-[var(--navy)] disabled:opacity-50">
          {loading ? "加载中…" : "加载更多"}
        </button>
      )}
    </section>
  );
}
