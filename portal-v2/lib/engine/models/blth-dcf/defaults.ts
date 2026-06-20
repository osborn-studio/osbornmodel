import type { Inputs } from "../../types";

/**
 * 百利天恒 综合 DCF 估值模型默认假设（复现《百利天恒_综合估值模型_v6.38.xlsx》内嵌校验值）。
 * 货币单位：¥ 亿（除每适应症 launchPrice 为 单价 元/币种内）。
 * 暴露输入约 22 个（§H）：DCF 假设 6 + 经营假设 6 + 每适应症 5×2=10。
 * 其余（流行病学/亚型/治疗线/ramp/价格 schedule/capex%/RD 早期绝对值）为 compute.ts 内置常量。
 */
export const BLTH_DEFAULTS: Inputs = {
  // ---- DCF 假设 ----
  wacc: 0.1, // 加权平均资本成本
  g: 0.03, // 永续增长率（Gordon 终值）
  shares: 4.13, // 总股本（亿股）
  tax_rate: 0.15, // 所得税率
  net_debt_adj: -23.28, // 净负债调整（亿元，加到 EV → 股权价值）
  hk_ipo: 30, // 港股 IPO 募资增厚（亿元）

  // ---- 经营假设 ----
  gross_margin: 0.73, // 毛利率
  sga_pct: 0.3, // 销售费用 占收入比
  mgmt_pct: 0.1, // 管理费用 占收入比
  rd_pct: 0.15, // 研发费用 占收入比（2029+）
  exchange: 7.2, // USD→CNY 汇率
  generics_base: 2.0, // 仿制药 2026 起始收入（亿元）

  // ---- 每适应症（5×2=10）ceiling + launchPrice（单价 元/币种内）----
  cn_nsclc_ceiling: 0.85,
  cn_nsclc_launchPrice: 150000,
  cn_breast_ceiling: 0.85,
  cn_breast_launchPrice: 150000,
  cn_npc_ceiling: 0.88,
  cn_npc_launchPrice: 120000,
  us_nsclc_ceiling: 0.8,
  us_nsclc_launchPrice: 220000,
  us_breast_ceiling: 0.8,
  us_breast_launchPrice: 220000,
};
