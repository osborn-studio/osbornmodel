import type { InputField, ModelDefinition, OutputSpec } from "../../types";
import { computeIncomeHold } from "./compute";
import { IH_DEFAULTS } from "./defaults";

const d = IH_DEFAULTS;

const inputs: InputField[] = [
  // General
  { key: "leasable_area", label: "可租面积", type: "number", unit: "m²", default: d.leasable_area as number, group: "General 物业" },
  { key: "acquisition_price", label: "收购价", type: "currency", default: d.acquisition_price as number, group: "General 物业" },

  // Income
  { key: "rent_psm_month", label: "月租金单价", type: "number", unit: "元/m²/月", default: d.rent_psm_month as number, group: "Income 租金" },
  { key: "occupancy", label: "出租率", type: "percent", default: d.occupancy as number, group: "Income 租金" },
  { key: "rent_growth", label: "年租金增长", type: "percent", default: d.rent_growth as number, group: "Income 租金" },

  // OpEx
  { key: "opex_ratio", label: "运营成本率", type: "percent", default: d.opex_ratio as number, group: "OpEx 运营成本", help: "占有效租金收入比例" },
  { key: "property_tax", label: "物业税", type: "currency", default: d.property_tax as number, group: "OpEx 运营成本" },
  { key: "land_tax", label: "土地税", type: "currency", default: d.land_tax as number, group: "OpEx 运营成本" },
  { key: "pm_fee", label: "物管费", type: "currency", default: d.pm_fee as number, group: "OpEx 运营成本" },

  // Acquisition costs
  { key: "stamp_duty", label: "印花/契税", type: "percent", default: d.stamp_duty as number, group: "Acquisition 收购费用" },
  { key: "acq_commission", label: "收购佣金", type: "percent", default: d.acq_commission as number, group: "Acquisition 收购费用" },
  { key: "other_acq", label: "其他收购费用", type: "currency", default: d.other_acq as number, group: "Acquisition 收购费用", help: "法务等金额" },

  // Holding & timing
  { key: "hold_years", label: "持有期", type: "integer", unit: "年", default: d.hold_years as number, group: "Holding 持有期" },
  { key: "start_date", label: "起始日", type: "date", default: d.start_date as string, group: "Holding 持有期" },

  // Financing
  { key: "loan_ltv", label: "LTV", type: "percent", default: d.loan_ltv as number, group: "Financing 融资" },
  { key: "interest_rate", label: "利率", type: "percent", default: d.interest_rate as number, group: "Financing 融资" },
  { key: "facility_fee", label: "手续费", type: "percent", default: d.facility_fee as number, group: "Financing 融资" },
  { key: "loan_term_years", label: "贷款年限", type: "integer", unit: "年", default: d.loan_term_years as number, group: "Financing 融资" },
  {
    key: "amortization", label: "还款方式", type: "select", default: d.amortization as string, group: "Financing 融资",
    options: [
      { value: "interest_only", label: "先息后本" },
      { value: "amortizing", label: "等额本息" },
    ],
  },

  // Exit
  {
    key: "exit_method", label: "退出方式", type: "select", default: d.exit_method as string, group: "Exit 退出",
    options: [
      { value: "cap_rate", label: "资本化率法" },
      { value: "fixed_price", label: "固定价/升值率法" },
    ],
  },
  { key: "exit_cap_rate", label: "退出资本化率", type: "percent", default: d.exit_cap_rate as number, group: "Exit 退出", dependsOn: "exit_method", dependsValue: "cap_rate" },
  { key: "exit_price", label: "退出售价", type: "currency", default: d.exit_price as number, group: "Exit 退出", dependsOn: "exit_method", dependsValue: "fixed_price", help: "为 0 时按升值率推算" },
  { key: "price_growth", label: "年升值率", type: "percent", default: d.price_growth as number, group: "Exit 退出", dependsOn: "exit_method", dependsValue: "fixed_price" },
  { key: "selling_costs", label: "退出费用", type: "percent", default: d.selling_costs as number, group: "Exit 退出", help: "佣金+税" },

  // Tax
  { key: "cit", label: "经营所得税 CIT", type: "percent", default: d.cit as number, group: "Tax 税" },
  { key: "withholding_tax", label: "预提税", type: "percent", default: d.withholding_tax as number, group: "Tax 税" },
];

const outputs: OutputSpec[] = [
  { key: "going_in_yield", label: "入手毛收益率", format: "pct", emphasis: true },
  { key: "net_yield", label: "净收益率", format: "pct", emphasis: true },
  { key: "cash_on_cash", label: "首年现金回报率", format: "pct", emphasis: true },
  { key: "unlevered_irr", label: "无杠杆 IRR", format: "pct" },
  { key: "levered_irr", label: "杠杆 IRR", format: "pct", emphasis: true },
  { key: "equity_multiple", label: "股本倍数 MOIC", format: "x" },
  { key: "noi_y1", label: "第1年 NOI", format: "currency" },
  { key: "exit_value", label: "退出估值", format: "currency" },
  { key: "acq_total", label: "含费收购总额", format: "currency" },
  { key: "equity_0", label: "初始股本", format: "currency" },
];

export const incomeHold: ModelDefinition = {
  id: "income-hold",
  name: "收购持有型（Income & Hold）",
  currency: "CNY",
  description: "买入 + 持有出租 + 退出的收益型物业模型：租金回报、现金回报率与持有期 IRR，支持资本化率/固定价两种退出口径。",
  inputs,
  outputs,
  compute: computeIncomeHold,
};
