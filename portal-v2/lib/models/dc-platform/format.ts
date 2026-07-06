/* 数据中心平台（DC Platform）数字格式化函数（从 components/DcPlatformStudio.tsx 逐字提取，数值/逻辑不变）。 */

/* ════════════════════════ 数字格式化 ════════════════════════ */
export function money(v: number | undefined | null, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function pct(v: number | undefined | null, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}
export function moic(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}×`;
}
