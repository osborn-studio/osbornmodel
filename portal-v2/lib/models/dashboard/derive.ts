/**
 * MarketDashboard / OpsDashboard 共用的纯计算逻辑抽取。
 *
 * 从两个组件内联代码逐字迁移，行为保持完全一致（见 tests/models/dashboard-derive.test.ts 的 golden 用例）。
 */

/** 将输入字符串解析为数字；解析失败（NaN/Infinity）时回退 0。与两个 Dashboard 原有 num() 逐字一致。 */
export function num(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/** MarketDashboard 计算所需的最小字段集合。 */
export interface MarketDeriveInput {
  supply: number;
  demand: number;
  trend: { period: string; rent: number; price: number }[];
}

/** MarketDashboard 的三项派生指标：供需缺口 / 去化率 / 租金较期初变化。 */
export function marketDerived({ supply, demand, trend }: MarketDeriveInput) {
  const balance = supply - demand;
  const absorption = supply > 0 ? (demand / supply) * 100 : 0;
  const rentDelta = trend.length >= 2 ? trend[trend.length - 1].rent - trend[0].rent : 0;
  return { balance, absorption, rentDelta };
}

/** OpsDashboard 计算所需的最小字段集合。 */
export interface OpsDeriveInput {
  revenue: number;
  opex: number;
}

/** OpsDashboard 的两项派生指标：NOI / 利润率。 */
export function opsDerived({ revenue, opex }: OpsDeriveInput) {
  const noi = revenue - opex;
  const margin = revenue > 0 ? (noi / revenue) * 100 : 0;
  return { noi, margin };
}
