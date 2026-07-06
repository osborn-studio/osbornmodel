// 通用注册表模型 Workbench 的纯逻辑：从 components/ModelWorkbench.tsx 逐字迁移，
// 供 WorkbenchForm / WorkbenchViz / 编排器与测试共用。GOLDEN RULE：数值/格式化逻辑保持逐字不变。
import type { InputField, OutputSpec } from "@/lib/engine/types";
import { formatValue } from "@/lib/format";

export type Vals = Record<string, number | string>;

export function initialValues(inputs: InputField[]): Vals {
  const v: Vals = {};
  for (const f of inputs) v[f.key] = f.default;
  return v;
}

/**
 * 推断「数值变大」对该指标是利好(true)还是利空(false)。
 * 通用于所有模型,仅按 key 名语义推断,不硬编码任一模型的字段。
 * 默认越高越好(IRR/MOIC/YoC/NOI/收益/估值…);成本/投入/负债/回本期等越高越差。
 */
export function higherIsBetter(key: string): boolean {
  const k = key.toLowerCase();
  // 越高越差:成本、投入、负债、融资费用、收购对价、加权资本成本、回本年限
  if (/(cost|capex|loan|debt|financing|acq_total|wacc|payback|years)/.test(k)) return false;
  // 股本/权益投入越高 = 需投入更多 = 越差(equity_value/equity_multiple 等「价值/倍数」除外)
  if (/equity/.test(k) && !/(value|multiple|moic|per_share)/.test(k)) return false;
  return true;
}

/** 按指标格式生成 Δ 文案:pct → +x.x pp;x(比率)→ +x.xx×;currency/number → 带符号格式化 */
export function formatDelta(delta: number, fmt: OutputSpec["format"], currency: string): string {
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "±";
  const mag = Math.abs(delta);
  switch (fmt) {
    case "pct":
      return `${sign}${(mag * 100).toFixed(1)} pp`;
    case "x":
      return `${sign}${mag.toFixed(2)}×`;
    default:
      return `${sign}${formatValue(mag, fmt, currency)}`;
  }
}
