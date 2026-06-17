"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskConfig } from "@/lib/research-tasks";

interface JobSummary { id: string; company: string; status: "queued" | "running" | "done" | "failed"; stage: string | null; progress: number; createdAt: string; }
const STATUS_LABEL: Record<JobSummary["status"], string> = { queued: "排队中", running: "研究中", done: "已完成", failed: "失败" };

// 仅接收可序列化字段（不含 buildInput 函数——服务端组件不能向客户端传函数）。
export type ResearchTaskView = Omit<TaskConfig, "buildInput">;

export default function ResearchPanel({ task }: { task: ResearchTaskView }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/research/jobs?taskType=${task.id}`);
      if (res.ok) setJobs((await res.json()).jobs ?? []);
    } catch { /* 忽略，下周期重试 */ }
  }, [task.id]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const active = jobs.some((j) => j.status === "queued" || j.status === "running");
    if (active && !timer.current) timer.current = setInterval(() => void refresh(), 5000);
    if (!active && timer.current) { clearInterval(timer.current); timer.current = null; }
    return () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  }, [jobs, refresh]);

  const requiredOk = task.fields.filter((f) => f.required).every((f) => (form[f.name] ?? "").trim());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!requiredOk) return;
    setError(""); setBusy(true);
    try {
      // 仅提交非空字段（字段 name 即后端 validateInput 读取的 input 键）。
      // 不能把 task.buildInput 函数从服务端组件传到客户端，故在此就地组装。
      const input: Record<string, string> = {};
      for (const f of task.fields) {
        const v = (form[f.name] ?? "").trim();
        if (v) input[f.name] = v;
      }
      const res = await fetch("/api/research/jobs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskType: task.id, input }),
      });
      if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? "提交失败，请稍后重试"); return; }
      setForm({}); await refresh();
    } finally { setBusy(false); }
  }

  const inputStyle = { width: "100%", padding: "10px 13px", borderRadius: 10, fontSize: 14, border: "1px solid var(--border)", background: "var(--surface)" } as const;

  return (
    <div style={{ marginTop: 28 }}>
      <form onSubmit={submit} className="rounded-[18px] p-6" style={{ background: "var(--surface)", border: "1px solid var(--border)", boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)" }}>
        <div className="flex flex-col gap-4">
          {task.fields.map((f) => (
            <div key={f.name}>
              <label className="block mb-1.5" style={{ fontSize: 12, color: "var(--muted)" }}>{f.label}</label>
              {f.type === "textarea" ? (
                <textarea style={{ ...inputStyle, minHeight: 96, resize: "vertical" }} value={form[f.name] ?? ""} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} placeholder={f.placeholder} />
              ) : (
                <input style={inputStyle} value={form[f.name] ?? ""} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} placeholder={f.placeholder} maxLength={200} />
              )}
            </div>
          ))}
          <div>
            <button type="submit" disabled={busy || !requiredOk} className="font-semibold" style={{ padding: "10px 22px", borderRadius: 10, border: "none", cursor: "pointer", background: "var(--navy)", color: "#fff", opacity: busy || !requiredOk ? 0.55 : 1 }}>
              {busy ? "提交中…" : "发起研究"}
            </button>
          </div>
        </div>
        {error && <p style={{ color: "#a13030", fontSize: 13, marginTop: 10 }}>{error}</p>}
      </form>

      <div className="rounded-[18px] mt-5 overflow-hidden" style={{ border: "1px solid var(--border)", background: "var(--surface)" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead><tr style={{ background: "#f4f6fb", color: "var(--muted)", fontSize: 12, textAlign: "left" }}>
            <th style={{ padding: "10px 16px" }}>任务</th><th style={{ padding: "10px 16px" }}>状态</th><th style={{ padding: "10px 16px" }}>进度</th><th style={{ padding: "10px 16px" }}>发起时间</th><th style={{ padding: "10px 16px" }}></th>
          </tr></thead>
          <tbody>
            {jobs.length === 0 && (<tr><td colSpan={5} style={{ padding: "22px 16px", color: "var(--muted)" }}>尚无任务，填写上方表单发起第一单。</td></tr>)}
            {jobs.map((j) => (
              <tr key={j.id} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={{ padding: "11px 16px", fontWeight: 600 }}>{j.company}</td>
                <td style={{ padding: "11px 16px" }}>{STATUS_LABEL[j.status]}{j.status === "running" && j.stage ? <span style={{ color: "var(--muted)", fontSize: 12 }}>（{j.stage}）</span> : null}</td>
                <td style={{ padding: "11px 16px" }} className="num">{j.progress} 段</td>
                <td style={{ padding: "11px 16px", color: "var(--muted)" }} className="num">{j.createdAt.slice(0, 16).replace("T", " ")}</td>
                <td style={{ padding: "11px 16px", textAlign: "right" }}>{j.status === "done" ? <Link href={`/research/${task.id}/${j.id}`} style={{ color: "var(--navy)", fontWeight: 600 }}>查看报告 →</Link> : j.status === "failed" ? <span style={{ color: "#a13030", fontSize: 12 }}>失败，可重提</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
