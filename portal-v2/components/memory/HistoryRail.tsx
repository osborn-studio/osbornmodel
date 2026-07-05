import type { MemoryRow } from "@/lib/memory/store";

// 我的历史侧栏：展示本用户最近产出（title + 日期）。
export function HistoryRail({ items }: { items: MemoryRow[] }) {
  if (!items.length) return null;
  return (
    <aside style={{ margin: "0 auto 14px", maxWidth: 1320, fontSize: 12, color: "var(--muted)" }}>
      <span style={{ fontWeight: 600 }}>我的历史：</span>
      {items.slice(0, 5).map((it) => (
        <span key={it.id} style={{ marginLeft: 10 }}>{it.title}<span style={{ color: "var(--soft)", marginLeft: 4 }}>{it.created_at.slice(0, 10)}</span></span>
      ))}
    </aside>
  );
}
