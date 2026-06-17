import type { Inputs } from "../../types";

/** 数据中心（IDC）开发持有投资测算默认假设值。金额单位：万元。 */
export const DC_DEFAULTS: Inputs = {
  // 规模与能效
  it_load_mw: 10,
  pue: 1.4,
  // 投资（万元）
  build_cost_per_mw: 4000, // 单 MW 建设投资（含机电，不含 IT 设备）万元/MW
  it_capex_per_mw: 0, // IT 设备投资 万元/MW（0 表示客户自带）
  land_cost: 5000, // 土地+前期 一次性 万元
  // 工期与运营
  construction_years: 1,
  hold_years: 8,
  ramp_years: 3,
  stable_occupancy: 0.9,
  // 收入与运营
  rent_per_kw_month: 900, // 机柜租金 元/kW/月（按 IT 负荷计）
  electricity_price: 0.7, // 电价 元/kWh
  power_resale_margin: 0.05, // 转售电费毛利率
  opex_pct_of_revenue: 0.12,
  // 融资
  ltv: 0.5,
  loan_rate: 0.055,
  loan_term_years: 8,
  // 税与退出
  tax_rate: 0.25,
  exit_cap_rate: 0.08,
  // 时间轴起点（与其他模型一致，用于现金流贴现日期）
  start_date: "2026-01-01",
};
