"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

interface JobSummary {
  id: string;
  company: string;
  status: "queued" | "running" | "done" | "failed";
  stage: string | null;
  progress: number;
  createdAt: string;
}

const STATUS_LABEL: Record<JobSummary["status"], string> = {
  queued: "排队中", running: "研究中", done: "已完成", failed: "失败",
};
const STAGE_LABEL: Record<string, string> = {
  entity: "确认公司主体", plan: "生成研究计划", research: "分段检索与起草",
  verify: "交叉校验", report: "汇编报告",
};

export default function DiligencePanel() {
  const [company, setCompany] = useState("");
  const [notes, setNotes] = useState("");
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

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
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/diligence/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName: company.trim(), notes: notes.trim() || undefined }),
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "提交失败，请稍后重试");
        return;
      }
      setCompany("");
      setNotes("");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const input = {
    width: "100%", padding: "10px 13px", borderRadius: 10, fontSize: 14,
    border: "1px solid var(--border)", background: "var(--surface)",
  } as const;

  return (
    <div style={{ marginTop: 28 }}>
      <form onSubmit={submit} className="rounded-[18px] p-6"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
        <div className="grid gap-4" style={{ gridTemplateColumns: "1fr 1.6fr auto" }}>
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
      </form>

      <div className="rounded-[18px] mt-5 overflow-hidden" style={{ border: "1px solid var(--border)", background: "var(--surface)" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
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
                  {STATUS_LABEL[j.status]}
                  {j.status === "running" && j.stage ? (
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>（{STAGE_LABEL[j.stage] ?? j.stage}）</span>
                  ) : null}
                </td>
                <td style={{ padding: "11px 16px" }} className="num">{j.progress}/7 段</td>
                <td style={{ padding: "11px 16px", color: "var(--muted)" }} className="num">{j.createdAt.slice(0, 16).replace("T", " ")}</td>
                <td style={{ padding: "11px 16px", textAlign: "right" }}>
                  {j.status === "done" ? (
                    <Link href={`/diligence/${j.id}`} style={{ color: "var(--navy)", fontWeight: 600 }}>查看报告 →</Link>
                  ) : j.status === "failed" ? (
                    <span style={{ color: "#a13030", fontSize: 12 }}>已失败，可重新提交</span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
