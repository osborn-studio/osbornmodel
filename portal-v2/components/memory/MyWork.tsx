"use client";
import { useEffect, useState } from "react";
import type { MemoryRow } from "@/lib/memory/store";

const KIND_LABEL: Record<string, string> = { model_run: "模型", report: "报告", search: "搜索" };

type HistoryItem = MemoryRow & { user_id?: string; user_email?: string | null };

// 操作记录工作台：GET /api/history?q=。scope=all（admin 全量视图，逐条带用户归属）/ self（仅本人）。
export function MyWork() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [scope, setScope] = useState<"self" | "all">("self");
  const [loading, setLoading] = useState(false);

  async function load(query: string) {
    setLoading(true);
    try {
      const res = await fetch(`/api/history?q=${encodeURIComponent(query)}`);
      const data = await res.json().catch(() => ({ items: [] }));
      setItems(data.items ?? []);
      setScope(data.scope === "all" ? "all" : "self");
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
      {scope === "all" && (
        <div className="mb-3 flex items-center gap-2 rounded-[10px]" style={{ background: "#f6eed8", border: "1px solid #e8ddc4", padding: "8px 12px", fontSize: 12.5, color: "#7a5a17" }}>
          管理员视图 · 全部用户的操作记录（每次查看均写入审计）
        </div>
      )}
      <form onSubmit={onSubmit} style={{ display: "flex", gap: 8 }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={scope === "all" ? "搜索全部用户的操作记录…" : "搜索我的历史…"}
          style={{ flex: 1, padding: "8px 12px", border: "1px solid var(--border)", borderRadius: 9, fontSize: 13, background: "#fff" }}
        />
        <button
          className="rounded-[9px]"
          style={{ padding: "8px 16px", background: "var(--navy)", color: "#fff", border: "1px solid var(--navy)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
        >
          搜索
        </button>
      </form>
      {loading && <div style={{ color: "var(--muted)", fontSize: 12, marginTop: 8 }}>加载中…</div>}
      <ul style={{ marginTop: 12, display: "grid", gap: 8, listStyle: "none", padding: 0 }}>
        {items.map((it) => (
          <li key={it.id} style={{ fontSize: 13, borderBottom: "1px solid var(--border)", paddingBottom: 8 }}>
            {it.source_ref ? (
              <a href={it.source_ref} style={{ color: "var(--navy)", fontWeight: 600 }}>{it.title}</a>
            ) : (
              <span style={{ fontWeight: 600 }}>{it.title}</span>
            )}
            <span style={{ color: "var(--muted)", fontSize: 11, marginLeft: 6 }}>{KIND_LABEL[it.kind] ?? it.kind}</span>
            <span style={{ color: "var(--soft)", fontSize: 11, marginLeft: 6 }}>{it.created_at.slice(0, 10)}</span>
            {scope === "all" && (
              <span
                className="num"
                style={{ marginLeft: 8, fontSize: 11, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 999, padding: "1px 8px" }}
              >
                {it.user_email ?? (it.user_id ? `${it.user_id.slice(0, 8)}…` : "未知用户")}
              </span>
            )}
            {it.kind === "model_run" && (
              <span className="block pt-1 text-[10.5px] text-[var(--negative)]">
                旧记录 · 版本未知 · 来源不可用 · 不可重放
              </span>
            )}
          </li>
        ))}
      </ul>
      {!loading && items.length === 0 && <div style={{ color: "var(--soft)", fontSize: 12, marginTop: 8 }}>暂无记录</div>}
    </div>
  );
}
