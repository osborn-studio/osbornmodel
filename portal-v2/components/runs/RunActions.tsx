"use client";
import { useState } from "react";
import type { TrialEventInput } from "@/lib/playground/trial-contract";
export function RunActions({ runId, canExport }: { runId: string; canExport: boolean }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(payload: TrialEventInput) {
    setPending(true); setMessage(""); setError("");
    try {
      const response = await fetch(`/api/runs/${runId}/events`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error((await response.json()).error ?? "操作失败");
      if (payload.kind === "export") {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a"); link.href = url; link.download = `run-${runId}.json`; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMessage("JSON 已准备，导出事件已保存。");
      } else setMessage("反馈已保存并关联本次运行。");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "操作失败"); }
    finally { setPending(false); }
  }
  return <section aria-label="运行导出与反馈" className="rounded-xl border border-[var(--border)] bg-white p-4 text-sm">
    <div className="flex flex-wrap gap-3">
      <button disabled={pending || !canExport} onClick={() => void submit({ kind: "export", format: "json" })} className="rounded border px-3 py-2 disabled:opacity-50">导出运行 JSON</button>
      <button disabled={pending} onClick={() => void submit({ kind: "feedback", rating: "helpful", comment: "" })} className="rounded border px-3 py-2 disabled:opacity-50">结果有帮助</button>
      <button disabled={pending} onClick={() => void submit({ kind: "feedback", rating: "not-helpful", comment: "" })} className="rounded border px-3 py-2 disabled:opacity-50">结果需改进</button>
    </div>
    {message && <p role="status" className="mt-2">{message}</p>}
    {error && <p role="alert" className="mt-2 text-[var(--negative)]">{error}</p>}
  </section>;
}
