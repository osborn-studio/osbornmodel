/* DCF 数字/敏感性热力图格式化函数（从 components/DcfStudio.tsx 逐字提取，数值/逻辑不变）。 */

/* ════════════════════════ 数字格式化 ════════════════════════ */
export function num(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function pct(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}
export function axis(v: number | string): string {
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "—";
  return Math.abs(v) <= 1 ? `${(v * 100).toFixed(1)}%` : num(v, 2);
}

/* 敏感性热力图配色（复用门户 Charts.tsx 算法：0 淡红→0.5 浅蓝→1 主蓝）。 */
function lerp(a: number, b: number, t: number) { return Math.round(a + (b - a) * t); }
export function heatColor(t: number): { bg: string; light: boolean } {
  if (t < 0.5) {
    const k = t / 0.5;
    return { bg: `rgb(${lerp(246, 234, k)},${lerp(211, 242, k)},${lerp(203, 251, k)})`, light: false };
  }
  const k = (t - 0.5) / 0.5;
  return { bg: `rgb(${lerp(220, 46, k)},${lerp(235, 117, k)},${lerp(46, 117, k)})`, light: k > 0.4 };
}
