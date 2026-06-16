"use client";

import { useEffect, useRef, useState } from "react";

export default function ReportViewer({ jobId, apiBase = "/api/diligence/jobs" }: { jobId: string; apiBase?: string }) {
  const [status, setStatus] = useState<string>("loading");
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const res = await fetch(`${apiBase}/${jobId}`);
        if (!res.ok) { setError("任务不存在或后端不可达"); return; }
        const job = await res.json();
        if (stop) return;
        setStatus(job.status);
        if (job.status === "done") {
          const r = await fetch(`${apiBase}/${jobId}/report`);
          if (r.ok) setHtml(await r.text());
          else setError("报告获取失败");
        } else if (job.status === "failed") {
          setError(job.error ?? "任务失败");
        } else {
          setTimeout(() => void tick(), 5000);
        }
      } catch {
        if (!stop) setTimeout(() => void tick(), 5000);
      }
    }
    void tick();
    return () => { stop = true; };
  }, [jobId, apiBase]);

  if (error) return <p style={{ color: "#a13030", marginTop: 24 }}>{error}</p>;
  if (!html) return <p style={{ color: "var(--muted)", marginTop: 24 }}>报告生成中（{status}）… 本页会自动刷新。</p>;

  return (
    <div style={{ marginTop: 20 }}>
      <button onClick={() => frame.current?.contentWindow?.print()} className="font-semibold"
        style={{ padding: "9px 20px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", marginBottom: 14 }}>
        打印 / 另存 PDF
      </button>
      {/* sandbox 禁用脚本（报告为纯静态 HTML，无需脚本），杜绝来源链接触发的 XSS；
          保留 allow-same-origin 以便父页调用 contentWindow.print()，allow-modals 供打印对话框。 */}
      <iframe ref={frame} srcDoc={html} title="尽调报告" sandbox="allow-same-origin allow-modals"
        style={{ width: "100%", height: "78vh", border: "1px solid var(--border)", borderRadius: 14, background: "#fff" }} />
    </div>
  );
}
