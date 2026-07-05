"use client";
import { useEffect, useState } from "react";
import type { MemoryRow } from "@/lib/memory/store";

const KIND_LABEL: Record<string, string> = { model_run: "模型", report: "报告", search: "搜索" };

// 我的历史工作台：GET /api/history?q= 搜索/列出本人记忆（模型运行/报告/搜索）。
export function MyWork() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<MemoryRow[]>([]);
  const [loading, setLoading] = useState(false);

  async function load(query: string) {
    setLoading(true);
    try {
      const res = await fetch(`/api/history?q=${encodeURIComponent(query)}`);
      const data = await res.json().catch(() => ({ items: [] }));
      setItems(data.items ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void load(q);
  }

  return (
    <div style={{ maxWidth: 720, margin: "0 auto" }}>
      <form onSubmit={onSubmit} style={{ display: "flex", gap: 8 }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜索我的历史…"
          style={{ flex: 1, padding: "7px 11px", border: "1px solid var(--border)", borderRadius: 8, fontSize: 13 }}
        />
        <button style={{ padding: "7px 14px" }}>搜索</button>
      </form>
      {loading && <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 8 }}>加载中…</div>}
      <ul style={{ marginTop: 10, display: "grid", gap: 8, listStyle: "none", padding: 0 }}>
        {items.map((it) => (
          <li key={it.id} style={{ fontSize: 13, borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
            {it.source_ref ? (
              <a href={it.source_ref} style={{ color: "var(--navy)", fontWeight: 600 }}>{it.title}</a>
            ) : (
              <span style={{ fontWeight: 600 }}>{it.title}</span>
            )}
            <span style={{ color: "var(--muted)", fontSize: 11, marginLeft: 6 }}>{KIND_LABEL[it.kind] ?? it.kind}</span>
            <span style={{ color: "var(--soft)", fontSize: 11, marginLeft: 6 }}>{it.created_at.slice(0, 10)}</span>
          </li>
        ))}
      </ul>
      {!loading && items.length === 0 && <div style={{ color: "var(--soft)", fontSize: 12, marginTop: 8 }}>暂无记录</div>}
    </div>
  );
}
