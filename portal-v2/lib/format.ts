export type Fmt = "pct" | "x" | "currency" | "number";

export function formatValue(v: number, fmt: Fmt, currency = "AUD"): string {
  if (!Number.isFinite(v)) return "—";
  switch (fmt) {
    case "pct":
      return `${(v * 100).toFixed(1)}%`;
    case "x":
      return `${v.toFixed(2)}×`;
    case "currency":
      return new Intl.NumberFormat("zh-CN", {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }).format(v);
    case "number":
      return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }).format(v);
  }
}

export function formatAxis(v: number, fmt?: Fmt): string {
  if (fmt === "pct") return `${(v * 100).toFixed(0)}%`;
  if (fmt === "currency") {
    if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
    if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(0)}K`;
    return String(v);
  }
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }).format(v);
}

export function compactCurrency(v: number): string {
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(0)}K`;
  return `${sign}${abs.toFixed(0)}`;
}
