"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { deliveryLabel, RESEARCH_STATUS_LABEL, type ResearchJobSummary } from "@/lib/research-job-ui";
const STAGE_LABEL: Record<string, string> = {
  entity: "确认公司主体", plan: "生成研究计划", research: "分段检索与起草",
  verify: "交叉校验", report: "汇编报告",
};

export default function DiligencePanel() {
  const [company, setCompany] = useState("");
  const [notes, setNotes] = useState("");
  const [jobs, setJobs] = useState<ResearchJobSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [canceling, setCanceling] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingIdempotencyKey = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/diligence/jobs");
      if (res.ok) setJobs((await res.json()).jobs ?? []);
    } catch { /* 网络抖动忽略，下个周期重试 */ }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    const active = jobs.some((j) => j.status === "queued" || j.status === "running");
    if (active && !timer.current) timer.current = setInterval(() => void refresh(), 5000);
    if (!active && timer.current) { clearInterval(timer.current); timer.current = null; }
    return () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  }, [jobs, refresh]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!company.trim()) return;
    setError(""); setNotice("");
    setBusy(true);
    try {
      const idempotencyKey = pendingIdempotencyKey.current ?? `diligence:${crypto.randomUUID()}`;
      pendingIdempotencyKey.current = idempotencyKey;
      const res = await fetch("/api/diligence/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName: company.trim(), notes: notes.trim() || undefined, idempotencyKey }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status < 500) pendingIdempotencyKey.current = null;
        setError(body.error ?? "提交失败，请稍后重试");
        return;
      }
      pendingIdempotencyKey.current = null;
      setNotice(body.deduplicated ? "网络重试已复用原任务，没有重复创建。" : "任务已持久化入队。即使服务重启也会继续处理。");
      setCompany("");
      setNotes("");
      await refresh();
    } catch {
      setError("网络中断；再次提交会使用同一幂等键，不会重复创建任务。");
    } finally {
      setBusy(false);
    }
  }

  async function cancel(jobId: string) {
    setCanceling(jobId); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/diligence/jobs/${jobId}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setError(body.error ?? "取消失败，请刷新后重试"); return; }
      setNotice("任务已取消；在途执行的旧租约已失效，后续结果不会写入。");
      await refresh();
    } catch {
      setError("取消请求未送达，请刷新状态后重试。");
    } finally { setCanceling(null); }
  }

  const input = {
    width: "100%", padding: "10px 13px", borderRadius: 10, fontSize: 14,
    border: "1px solid var(--border)", background: "var(--surface)",
  } as const;

  return (
    <div style={{ marginTop: 28 }}>
      <form onSubmit={submit} className="rounded-[18px] p-6"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
        <div className="grid gap-4 md:grid-cols-[1fr_1.6fr_auto]">
          <div>
            <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>公司名 *</label>
            <input style={input} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="如：宁德时代" maxLength={100} required />
          </div>
          <div>
            <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>研究侧重（选填）</label>
            <input style={input} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="如：重点关注产能与供应链瓶颈" maxLength={500} />
          </div>
          <div style={{ alignSelf: "end" }}>
            <button type="submit" disabled={busy || !company.trim()} className="font-semibold"
              style={{ padding: "10px 22px", borderRadius: 10, border: "none", cursor: "pointer",
                       background: "var(--navy)", color: "#fff", opacity: busy || !company.trim() ? 0.55 : 1 }}>
              {busy ? "提交中…" : "发起尽调"}
            </button>
          </div>
        </div>
        {error && <p style={{ color: "#a13030", fontSize: 13, marginTop: 10 }}>{error}</p>}
        {notice && <p role="status" style={{ color: "#276342", fontSize: 13, marginTop: 10 }}>{notice}</p>}
      </form>

      <div className="rounded-[18px] mt-5 overflow-hidden" style={{ border: "1px solid var(--border)", background: "var(--surface)" }}>
        <div className="grid gap-3 p-3 md:hidden">
          {jobs.length === 0 && <p className="px-1 py-3 text-[13px] text-[var(--muted)]">尚无尽调任务，输入公司名发起第一单。</p>}
          {jobs.map((j) => (
            <article key={j.id} className="rounded-xl border border-[var(--border)] p-4">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-[14px] font-semibold text-[var(--navy)]">{j.company}</h2>
                <span className="shrink-0 text-[12px] font-semibold">{RESEARCH_STATUS_LABEL[j.status]}</span>
              </div>
              <p className="mt-2 text-[12px] text-[var(--muted)]">{deliveryLabel(j.queue) ?? "旧任务 · 无投递状态"}</p>
              <p className="num mt-1 text-[11px] text-[var(--soft)]">{j.progress}/7 段 · {j.createdAt.slice(0, 16).replace("T", " ")}</p>
              <div className="mt-3 flex items-center gap-3">
                {j.status === "done" ? <Link href={`/diligence/${j.id}`} className="text-[12px] font-semibold text-[var(--navy)]">查看报告 →</Link> : null}
                {j.status === "failed" ? <span className="text-[12px] text-[#a13030]">已失败，可重新提交</span> : null}
                {j.queue?.cancelable ? <button type="button" onClick={() => void cancel(j.id)} disabled={canceling === j.id} className="text-[12px] font-semibold text-[#a13030] disabled:opacity-50">{canceling === j.id ? "取消中…" : "取消任务"}</button> : null}
              </div>
            </article>
          ))}
        </div>
        <table className="hidden md:table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead>
            <tr style={{ background: "#f4f6fb", color: "var(--muted)", fontSize: 12, textAlign: "left" }}>
              <th style={{ padding: "10px 16px" }}>公司</th>
              <th style={{ padding: "10px 16px" }}>状态</th>
              <th style={{ padding: "10px 16px" }}>进度</th>
              <th style={{ padding: "10px 16px" }}>发起时间</th>
              <th style={{ padding: "10px 16px" }}></th>
            </tr>
          </thead>
          <tbody>
            {jobs.length === 0 && (
              <tr><td colSpan={5} style={{ padding: "22px 16px", color: "var(--muted)" }}>尚无尽调任务，输入公司名发起第一单。</td></tr>
            )}
            {jobs.map((j) => (
              <tr key={j.id} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "11px 16px", fontWeight: 600 }}>{j.company}</td>
                <td style={{ padding: "11px 16px" }}>
                  {RESEARCH_STATUS_LABEL[j.status]}
                  {j.status === "running" && j.stage ? (
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>（{STAGE_LABEL[j.stage] ?? j.stage}）</span>
                  ) : null}
                  {deliveryLabel(j.queue) && <div style={{ color: "var(--muted)", fontSize: 11.5, marginTop: 2 }}>{deliveryLabel(j.queue)}</div>}
                </td>
                <td style={{ padding: "11px 16px" }} className="num">{j.progress}/7 段</td>
                <td style={{ padding: "11px 16px", color: "var(--muted)" }} className="num">{j.createdAt.slice(0, 16).replace("T", " ")}</td>
                <td style={{ padding: "11px 16px", textAlign: "right" }}>
                  {j.status === "done" ? (
                    <Link href={`/diligence/${j.id}`} style={{ color: "var(--navy)", fontWeight: 600 }}>查看报告 →</Link>
                  ) : j.status === "failed" ? (
                    <span style={{ color: "#a13030", fontSize: 12 }}>已失败，可重新提交</span>
                  ) : null}
                  {j.queue?.cancelable ? <button type="button" onClick={() => void cancel(j.id)} disabled={canceling === j.id} className="ml-3 text-[12px] font-semibold text-[#a13030] disabled:opacity-50">{canceling === j.id ? "取消中…" : "取消任务"}</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
