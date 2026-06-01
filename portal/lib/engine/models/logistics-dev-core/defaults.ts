import type { Inputs } from "../../types";

/**
 * 物流"开发持有退出"型（Develop-to-Core）默认假设（规格 §5C，源 Sample Model.xlsx 分析）。
 * 币种 RMB。区分：blended（非逐户）租约口径。
 */
export const LOGI_DEFAULTS: Inputs = {
  // General 物业
  land_mu: 100.32,
  land_sqm: 66_880,
  gfa: 220_209,
  warehouse_area: 153_286,
  office_area: 7_380,
  unleasable_area: 58_843,
  gla: 160_666,

  // Cost 成本
  land_cost_per_mu: 3_000_000,
  deed_stamp: 0.008133, // 契税/印花（× 土地价），复刻 2,447,811
  construction_psm: 3_315, // RMB/m² GFA
  dm_fee: 0.045, // 开发管理费（× 建安）
  broker_dd_misc: 7_250_000,

  // Operating 运营（blended 口径）
  rent_effective_gla: 1.713, // 有效租金 RMB/m²/日（on GLA）；校准使稳定 YoC≈7.0%
  rent_growth: 0.04,
  stabilized_occupancy: 0.95,
  nominal_rental_pct: 0.7, // 名义租金率（有效/面租），用于展示面租
  property_expense: 0.08, // RMB/m²/日（on GLA）
  insurance_psm: 5, // RMB/m²/年（on GLA）
  land_use_tax: 6, // RMB/m²/年（on GFA）
  urban_re_tax: 0.12, // 城市房产税（× 租金收入）
  am_fee: 0.05, // 运营方资管费（× NOI）
  company_opex: 2_000_000, // 公司运营费 RMB/年
  annual_tax_penalty: 0, // 年度税务罚款（§5C.6 需确认，默认 0）
  cost_inflation: 0.03,

  // Timing 时间
  land_date: "2022-08-01",
  construction_start: "2022-12-01",
  construction_months: 24,
  completion_date: "2024-12-01",
  operations_start: "2025-01-01",
  leaseup_months: 12,
  stabilization_date: "2025-12-01",
  exit_date: "2026-08-01",
  hold_years: 4,

  // Capital 两段式债务
  constr_ltc: 0.58,
  constr_rate: 0.05,
  constr_fee: 0.003,
  op_ltv: 0.5,
  op_valuation: 1_396_300_000, // 稳定估值（经营贷基数）
  op_rate: 0.05,
  op_fee: 0.003,
  op_drawdown_date: "2026-06-01",

  // Tax 中国税制
  vat_rent: 0.09,
  vat_add: 0.12,
  cit: 0.25,
  cgt_wht: 0.1,
  div_wht: 0.1,

  // Exit 退出
  exit_method: "cap_rate",
  exit_cap_rate: 0.049,
  exit_price: 0,
  price_growth: 0.04,
  disposition_cost: 0.005,

  // Promote JV 分配
  fund_pct: 0.8,
  op_pct: 0.2,
};

/** 五级 promote（规格 §5C.2 / 分析 §6）。 */
export const LOGI_HURDLES = [0.14, 0.18, 0.2, 0.3, 0.3];
export const LOGI_PROMOTES = [0.0, 0.15, 0.2, 0.25, 0.25];
