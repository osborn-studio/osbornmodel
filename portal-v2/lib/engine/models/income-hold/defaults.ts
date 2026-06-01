import type { Inputs } from "../../types";

/** 收购持有型（Income & Hold）默认假设值（规格 §5B）。 */
export const IH_DEFAULTS: Inputs = {
  // General
  leasable_area: 8000,
  acquisition_price: 80_000_000,
  // Income
  rent_psm_month: 100,
  occupancy: 0.95,
  rent_growth: 0.03,
  // OpEx
  opex_ratio: 0.25,
  property_tax: 0,
  land_tax: 0,
  pm_fee: 0,
  // Acquisition costs
  stamp_duty: 0.05,
  acq_commission: 0.01,
  other_acq: 200_000,
  // Holding & timing
  hold_years: 5,
  start_date: "2026-01-01",
  // Financing
  loan_ltv: 0.5,
  interest_rate: 0.06,
  facility_fee: 0.01,
  amortization: "interest_only",
  loan_term_years: 10,
  // Exit
  exit_method: "cap_rate",
  exit_cap_rate: 0.05,
  exit_price: 0,
  price_growth: 0.03,
  selling_costs: 0.02,
  // Tax
  cit: 0.25,
  withholding_tax: 0.1,
};
