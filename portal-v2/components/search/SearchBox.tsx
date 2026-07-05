"use client";
import { useState } from "react";
// 用户搜索框：POST /api/search，渲染带引用的结果；compact 用于 ModelShell freshData 槽。
export function SearchBox({ compact = false }: { compact?: boolean }) {
  const [q, setQ] = useState(""); const [results, setResults] = useState<Array<{ title: string; url: string; snippet: string; domain?: string; sourceType?: string }>>([]); const [msg, setMsg] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault(); setMsg("");
    const res = await fetch("/api/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: q }) });
    if (res.status === 429) { setMsg((await res.json().catch(() => ({}))).error ?? "配额已用完"); return; }
    const data = await res.json().catch(() => ({ results: [] }));
    setResults(data.results ?? []);
  }
  return (
    <div style={compact ? { maxWidth: 280 } : { maxWidth: 720, margin: "0 auto" }}>
      <form onSubmit={go} style={{ display: "flex", gap: 8 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="查最新数据…" style={{ flex: 1, padding: "7px 11px", border: "1px solid var(--border)", borderRadius: 8, fontSize: 13 }} />
        <button style={{ padding: "7px 14px" }}>搜索</button>
      </form>
      {msg && <div style={{ color: "#c00", fontSize: 12, marginTop: 6 }}>{msg}</div>}
      <ul style={{ marginTop: 10, display: "grid", gap: 8, listStyle: "none", padding: 0 }}>
        {results.map((r, i) => (
          <li key={i} style={{ fontSize: 13 }}>
            <a href={r.url} target="_blank" rel="noreferrer" style={{ color: "var(--navy)", fontWeight: 600 }}>{r.title}</a>
            <span style={{ color: "var(--muted)", fontSize: 11, marginLeft: 6 }}>{r.domain}{r.sourceType === "authoritative" ? " · 权威" : ""}</span>
            <div style={{ color: "var(--soft)" }}>{r.snippet}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
