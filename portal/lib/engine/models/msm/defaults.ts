import type { Inputs } from "../../types";

/** MSM 模型默认假设值（规格 §5.1）。基准情景，黄金回归即以此为输入。 */
export const MSM_DEFAULTS: Inputs = {
  // General
  land_area: 488.5,
  gfa: 1914,
  condo_area: 960,
  retail_area: 154,
  // Cost
  land_cost: 15_596_330,
  land_deposit_pct: 0.1,
  acq_commission: 0.02,
  stamp_duty: 0.07,
  hard_cost: 7_800_000,
  soft_cost: 600_000,
  construction_profit: 0.15,
  dm_fee: 0.05,
  // Timing
  analysis_start: "2026-04-15",
  land_deposit_date: "2026-04-15",
  land_settle_date: "2026-07-15",
  construction_start: "2026-09-01",
  construction_months: 18,
  completion_date: "2028-02-29",
  exit_date: "2028-06-28",
  delay_months: 0,
  // Sale & Exit
  condo_price_psm: 40_000,
  condo_units: 6,
  condo_unit_area: 160,
  condo_sales_per_month: 2,
  retail_price_psm: 30_000,
  retail_units: 1,
  sales_commission: 0.02,
  gst: 0.1,
  applyGST: "off",
  // Capital
  loan_ltc: 0.6,
  interest_rate: 0.095,
  facility_fee: 0.02,
  investor_equity: 7_200_000,
  // Tax / Distribution
  cit: 0.3,
  withholding_tax: 0.1,
  trading_tax: 0.07,
  distributed_via_trading: 0.9,
  retained_onshore: 0.1,
};

/** 利润瀑布 5 个 IRR 门槛与激励费（规格 §5.1 Promote）。 */
export const MSM_HURDLES = [0.1, 0.2, 0.3, 0.5, 1.0];
export const MSM_PROMOTES = [0.0, 0.15, 0.2, 0.25, 0.3];
