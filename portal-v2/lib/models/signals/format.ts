/* 集团效应台账（Group-Effect Signal Ledger）格式化函数（从 components/GroupEffectLedger.tsx 逐字提取，数值/逻辑不变）。 */

import { L_STRONG, L_MID, type Level } from "@/lib/signals/groupEffectLedger";

export const ACCENT = "#b03a5b";

/* ════════════════════════ 格式化 ════════════════════════ */
export function pct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}
export function fmtDate(v: string | undefined): string {
  const s = String(v ?? "").replace(/\D/g, "");
  if (s.length < 8) return s || "—";
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}
export function num(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/* 等级配色（强 绿 / 中 琥珀 / 弱 灰）。 */
export function levelColor(level: Level): { fg: string; bg: string } {
  if (level === L_STRONG) return { fg: "#1f7a4d", bg: "rgba(31,122,77,.1)" };
  if (level === L_MID) return { fg: "#9a6a12", bg: "rgba(196,154,58,.14)" };
  return { fg: "#5f6c82", bg: "var(--border-soft)" };
}
