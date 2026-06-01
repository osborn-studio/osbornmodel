import type { InputField, ModelDefinition, OutputSpec } from "../../types";
import { computeLogisticsDevCore } from "./compute";
import { LOGI_DEFAULTS } from "./defaults";

const d = LOGI_DEFAULTS;

const inputs: InputField[] = [
  // General
  { key: "land_mu", label: "土地面积", type: "number", unit: "亩", default: d.land_mu as number, group: "General 物业" },
  { key: "land_sqm", label: "土地面积", type: "number", unit: "m²", default: d.land_sqm as number, group: "General 物业" },
  { key: "gfa", label: "GFA 建筑面积", type: "number", unit: "m²", default: d.gfa as number, group: "General 物业" },
  { key: "warehouse_area", label: "仓库面积", type: "number", unit: "m²", default: d.warehouse_area as number, group: "General 物业" },
  { key: "office_area", label: "办公/辅楼面积", type: "number", unit: "m²", default: d.office_area as number, group: "General 物业" },
  { key: "unleasable_area", label: "不可租面积", type: "number", unit: "m²", default: d.unleasable_area as number, group: "General 物业", help: "雨棚/坡道" },
  { key: "gla", label: "可租面积 GLA", type: "number", unit: "m²", default: d.gla as number, group: "General 物业" },

  // Cost
  { key: "land_cost_per_mu", label: "土地单价", type: "currency", unit: "RMB/亩", default: d.land_cost_per_mu as number, group: "Cost 成本" },
  { key: "deed_stamp", label: "契税/印花", type: "percent", default: d.deed_stamp as number, group: "Cost 成本", help: "× 土地价" },
  { key: "construction_psm", label: "建安单价", type: "currency", unit: "RMB/m² GFA", default: d.construction_psm as number, group: "Cost 成本" },
  { key: "dm_fee", label: "开发管理费", type: "percent", default: d.dm_fee as number, group: "Cost 成本", help: "× 建安" },
  { key: "broker_dd_misc", label: "中介/尽调/杂费", type: "currency", unit: "RMB", default: d.broker_dd_misc as number, group: "Cost 成本" },

  // Operating
  { key: "rent_effective_gla", label: "有效租金", type: "number", unit: "RMB/m²/日", default: d.rent_effective_gla as number, group: "Operating 运营", help: "blended，on GLA" },
  { key: "nominal_rental_pct", label: "名义租金率", type: "percent", default: d.nominal_rental_pct as number, group: "Operating 运营", help: "有效/面租" },
  { key: "rent_growth", label: "租金增长", type: "percent", default: d.rent_growth as number, group: "Operating 运营" },
  { key: "stabilized_occupancy", label: "稳定出租率", type: "percent", default: d.stabilized_occupancy as number, group: "Operating 运营" },
  { key: "property_expense", label: "物业支出", type: "number", unit: "RMB/m²/日", default: d.property_expense as number, group: "Operating 运营" },
  { key: "insurance_psm", label: "保险", type: "number", unit: "RMB/m²/年", default: d.insurance_psm as number, group: "Operating 运营" },
  { key: "land_use_tax", label: "土地使用税", type: "number", unit: "RMB/m²/年", default: d.land_use_tax as number, group: "Operating 运营" },
  { key: "urban_re_tax", label: "城市房产税", type: "percent", default: d.urban_re_tax as number, group: "Operating 运营", help: "× 租金收入" },
  { key: "am_fee", label: "运营方 AM 费", type: "percent", default: d.am_fee as number, group: "Operating 运营", help: "× NOI" },
  { key: "company_opex", label: "公司运营费", type: "currency", unit: "RMB/年", default: d.company_opex as number, group: "Operating 运营" },
  { key: "annual_tax_penalty", label: "年度税务罚款", type: "currency", unit: "RMB/年", default: d.annual_tax_penalty as number, group: "Operating 运营", help: "§5C.6 需确认口径，默认 0" },

  // Timing
  { key: "land_date", label: "拿地日", type: "date", default: d.land_date as string, group: "Timing 时间" },
  { key: "construction_start", label: "开工日", type: "date", default: d.construction_start as string, group: "Timing 时间" },
  { key: "construction_months", label: "施工期", type: "integer", unit: "月", default: d.construction_months as number, group: "Timing 时间" },
  { key: "operations_start", label: "运营起始日", type: "date", default: d.operations_start as string, group: "Timing 时间" },
  { key: "leaseup_months", label: "招租期", type: "integer", unit: "月", default: d.leaseup_months as number, group: "Timing 时间" },
  { key: "stabilization_date", label: "稳定日", type: "date", default: d.stabilization_date as string, group: "Timing 时间" },
  { key: "exit_date", label: "退出日", type: "date", default: d.exit_date as string, group: "Timing 时间" },
  { key: "hold_years", label: "持有期", type: "integer", unit: "年", default: d.hold_years as number, group: "Timing 时间" },

  // Capital
  { key: "constr_ltc", label: "施工贷 LTC", type: "percent", default: d.constr_ltc as number, group: "Capital 资本结构" },
  { key: "constr_rate", label: "施工贷利率", type: "percent", default: d.constr_rate as number, group: "Capital 资本结构" },
  { key: "constr_fee", label: "施工贷手续费", type: "percent", default: d.constr_fee as number, group: "Capital 资本结构" },
  { key: "op_ltv", label: "经营贷 LTV", type: "percent", default: d.op_ltv as number, group: "Capital 资本结构", help: "基数=稳定估值" },
  { key: "op_valuation", label: "稳定估值", type: "currency", unit: "RMB", default: d.op_valuation as number, group: "Capital 资本结构" },
  { key: "op_rate", label: "经营贷利率", type: "percent", default: d.op_rate as number, group: "Capital 资本结构" },
  { key: "op_fee", label: "经营贷手续费", type: "percent", default: d.op_fee as number, group: "Capital 资本结构" },
  { key: "op_drawdown_date", label: "经营贷提款日", type: "date", default: d.op_drawdown_date as string, group: "Capital 资本结构" },

  // Tax
  { key: "vat_rent", label: "VAT 租金(销项)", type: "percent", default: d.vat_rent as number, group: "Tax 税制" },
  { key: "vat_add", label: "VAT 附加", type: "percent", default: d.vat_add as number, group: "Tax 税制" },
  { key: "cit", label: "经营所得税 CIT", type: "percent", default: d.cit as number, group: "Tax 税制" },
  { key: "cgt_wht", label: "资本利得预提", type: "percent", default: d.cgt_wht as number, group: "Tax 税制" },
  { key: "div_wht", label: "股息预提", type: "percent", default: d.div_wht as number, group: "Tax 税制" },

  // Exit
  { key: "exit_method", label: "退出方式", type: "select", default: d.exit_method as string, group: "Exit 退出", options: [{ value: "cap_rate", label: "资本化率法" }, { value: "fixed_price", label: "固定价/升值率法" }] },
  { key: "exit_cap_rate", label: "退出资本化率", type: "percent", default: d.exit_cap_rate as number, group: "Exit 退出", help: "退出价=退出年前瞻NOI÷cap；最大回报驱动", dependsOn: "exit_method", dependsValue: "cap_rate" },
  { key: "exit_price", label: "退出售价", type: "currency", unit: "RMB", default: d.exit_price as number, group: "Exit 退出", dependsOn: "exit_method", dependsValue: "fixed_price" },
  { key: "price_growth", label: "年升值率", type: "percent", default: d.price_growth as number, group: "Exit 退出", dependsOn: "exit_method", dependsValue: "fixed_price" },
  { key: "disposition_cost", label: "处置费用", type: "percent", default: d.disposition_cost as number, group: "Exit 退出" },

  // Promote
  { key: "fund_pct", label: "基金出资比例", type: "percent", default: d.fund_pct as number, group: "Promote JV 分配" },
  { key: "op_pct", label: "运营方出资比例", type: "percent", default: d.op_pct as number, group: "Promote JV 分配" },
];

const outputs: OutputSpec[] = [
  { key: "project_levered_irr", label: "项目杠杆 IRR", format: "pct", emphasis: true },
  { key: "fund_post_promote_irr", label: "基金计提后 IRR", format: "pct", emphasis: true },
  { key: "op_partner_irr", label: "运营方 IRR(含promote)", format: "pct", emphasis: true },
  { key: "project_levered_moic", label: "项目杠杆 MOIC", format: "x" },
  { key: "fund_post_promote_moic", label: "基金 MOIC", format: "x" },
  { key: "op_partner_moic", label: "运营方 MOIC", format: "x" },
  { key: "stab_yoc", label: "稳定 YoC", format: "pct" },
  { key: "exit_value", label: "退出估值", format: "currency" },
  { key: "total_dev_cost", label: "总开发成本", format: "currency" },
  { key: "total_equity", label: "总股本", format: "currency" },
  { key: "noi_stabilized", label: "稳定 NOI", format: "currency" },
  { key: "constr_loan", label: "施工贷额度", format: "currency" },
];

export const logisticsDevCore: ModelDefinition = {
  id: "logistics-dev-core",
  name: "物流开发持有退出型（Logistics Develop-to-Core）",
  currency: "CNY",
  description: "机构级中国物流仓储 develop-to-core：建设→招租稳定→按 cap rate 退出，JV(基金80/运营20)+五级 promote，含两段式债务与中国税制。",
  inputs,
  outputs,
  compute: computeLogisticsDevCore,
};
