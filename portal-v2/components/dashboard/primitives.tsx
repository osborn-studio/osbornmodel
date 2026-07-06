"use client";

/**
 * MarketDashboard / OpsDashboard 共用的展示层原语：卡片/输入框样式、表格样式、
 * Field/H/Metric/DelBtn/PrintStyles。从两个组件中逐字搬移，样式/className 保持字节级一致。
 */

export const card = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  boxShadow: "0 18px 36px -26px rgba(15,27,48,.18)",
} as const;
export const input = {
  width: "100%", padding: "8px 11px", borderRadius: 9, fontSize: 13.5,
  border: "1px solid var(--border)", background: "var(--surface)",
} as const;

export const addBtn = { fontSize: 12, color: "var(--navy)", background: "#eaf1fb", border: "1px solid #d8e6f7", borderRadius: 8, padding: "4px 10px", cursor: "pointer" } as const;
export const tbl = { width: "100%", borderCollapse: "collapse" as const, fontSize: 13 };
export const thr = { background: "#f4f6fb", color: "var(--muted)", fontSize: 11.5, textAlign: "left" as const };
export const th = { padding: "7px 10px", fontWeight: 500 };
export const trow = { borderTop: "1px solid var(--border)" };
export const td = { padding: "5px 8px" };
export const cellInput = { width: "100%", padding: "5px 8px", borderRadius: 7, fontSize: 13, border: "1px solid var(--border)", background: "var(--surface)" } as const;

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (<label className="block"><span className="block mb-1.5" style={{ fontSize: 11.5, color: "var(--muted)" }}>{label}</span>{children}</label>);
}

export function H({ children }: { children: React.ReactNode }) {
  return <div className="font-semibold tracking-tight mb-3" style={{ fontSize: 15 }}>{children}</div>;
}

export function Metric({ label, value, sub, pos, neg }: { label: string; value: string; sub?: string; pos?: boolean; neg?: boolean }) {
  return (
    <div className="rounded-[14px] p-4" style={card}>
      <small className="block mb-1.5" style={{ fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--muted)" }}>{label}</small>
      <b className="num" style={{ fontSize: 20, fontWeight: 600, color: pos ? "var(--positive)" : neg ? "#a13030" : undefined }}>{value}</b>
      {sub && <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>{sub}</div>}
    </div>
  );
}

export function DelBtn({ onClick }: { onClick: () => void }) {
  return <button onClick={onClick} className="no-print" style={{ border: "none", background: "transparent", cursor: "pointer", color: "var(--muted)", fontSize: 13 }} title="删除">✕</button>;
}

export function PrintStyles() {
  return (
    <style>{`@media print {
      .no-print { display: none !important; }
      header { display: none !important; }
      .dash-print-root { margin-top: 0 !important; }
      input { border: none !important; background: transparent !important; padding: 0 !important; }
    }`}</style>
  );
}
