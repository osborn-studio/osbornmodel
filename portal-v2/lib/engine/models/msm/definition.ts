import type { InputField, ModelDefinition, OutputSpec } from "../../types";
import { computeMsm } from "./compute";
import { MSM_DEFAULTS } from "./defaults";

const d = MSM_DEFAULTS;

const inputs: InputField[] = [
  // General
  { key: "land_area", label: "地块面积", type: "number", unit: "m²", default: d.land_area as number, group: "General 产品/地块" },
  { key: "gfa", label: "GFA 建筑面积", type: "number", unit: "m²", default: d.gfa as number, group: "General 产品/地块", help: "地上 1114 / 地下 800" },
  { key: "condo_area", label: "可售公寓面积", type: "number", unit: "m²", default: d.condo_area as number, group: "General 产品/地块" },
  { key: "retail_area", label: "零售面积", type: "number", unit: "m²", default: d.retail_area as number, group: "General 产品/地块" },

  // Cost
  { key: "land_cost", label: "土地价", type: "currency", unit: "AUD", default: d.land_cost as number, group: "Cost 成本" },
  { key: "land_deposit_pct", label: "土地定金比例", type: "percent", default: d.land_deposit_pct as number, group: "Cost 成本", help: "场景另有 5%" },
  { key: "acq_commission", label: "收购佣金", type: "percent", default: d.acq_commission as number, group: "Cost 成本", help: "× 土地价" },
  { key: "stamp_duty", label: "印花/契税", type: "percent", default: d.stamp_duty as number, group: "Cost 成本", help: "× 土地价" },
  { key: "hard_cost", label: "建安硬成本", type: "currency", unit: "AUD", default: d.hard_cost as number, group: "Cost 成本" },
  { key: "soft_cost", label: "建安软成本", type: "currency", unit: "AUD", default: d.soft_cost as number, group: "Cost 成本" },
  { key: "construction_profit", label: "施工利润率", type: "percent", default: d.construction_profit as number, group: "Cost 成本", help: "×（硬+软）" },
  { key: "dm_fee", label: "开发管理费", type: "percent", default: d.dm_fee as number, group: "Cost 成本", help: "×（硬+软）" },

  // Timing
  { key: "analysis_start", label: "分析起始", type: "date", default: d.analysis_start as string, group: "Timing 时间" },
  { key: "land_deposit_date", label: "土地定金日", type: "date", default: d.land_deposit_date as string, group: "Timing 时间" },
  { key: "land_settle_date", label: "土地结算日", type: "date", default: d.land_settle_date as string, group: "Timing 时间", help: "定金后约 3 个月" },
  { key: "construction_start", label: "开工日", type: "date", default: d.construction_start as string, group: "Timing 时间" },
  { key: "construction_months", label: "施工期", type: "integer", unit: "月", default: d.construction_months as number, group: "Timing 时间" },
  { key: "completion_date", label: "完工日", type: "date", default: d.completion_date as string, group: "Timing 时间" },
  { key: "exit_date", label: "退出完成日", type: "date", default: d.exit_date as string, group: "Timing 时间" },
  { key: "delay_months", label: "整体顺延月数", type: "integer", unit: "月", default: d.delay_months as number, group: "Timing 时间", help: "施工与销售时点整体后移（默认 0），用于调规延期情景" },

  // Sale & Exit
  { key: "condo_price_psm", label: "公寓单价", type: "currency", unit: "AUD/m²", default: d.condo_price_psm as number, group: "Sale & Exit 销售/退出" },
  { key: "condo_units", label: "公寓套数", type: "integer", default: d.condo_units as number, group: "Sale & Exit 销售/退出" },
  { key: "condo_unit_area", label: "单套公寓面积", type: "number", unit: "m²", default: d.condo_unit_area as number, group: "Sale & Exit 销售/退出" },
  { key: "condo_sales_per_month", label: "每月去化套数", type: "integer", default: d.condo_sales_per_month as number, group: "Sale & Exit 销售/退出" },
  { key: "retail_price_psm", label: "零售单价", type: "currency", unit: "AUD/m²", default: d.retail_price_psm as number, group: "Sale & Exit 销售/退出" },
  { key: "retail_units", label: "零售套数", type: "integer", default: d.retail_units as number, group: "Sale & Exit 销售/退出" },
  { key: "sales_commission", label: "销售佣金", type: "percent", default: d.sales_commission as number, group: "Sale & Exit 销售/退出" },
  { key: "gst", label: "GST 税率", type: "percent", default: d.gst as number, group: "Sale & Exit 销售/退出" },
  { key: "applyGST", label: "计提 GST", type: "select", default: d.applyGST as string, group: "Sale & Exit 销售/退出", help: "默认 off 复刻原模型；on 时按销售额计提", options: [{ value: "off", label: "关闭（复刻原模型）" }, { value: "on", label: "开启计提" }] },

  // Capital
  { key: "loan_ltc", label: "贷款 LTC", type: "percent", default: d.loan_ltc as number, group: "Capital 资本结构", help: "基数=土地+建安总成本，非仅建安" },
  { key: "interest_rate", label: "贷款利率", type: "percent", default: d.interest_rate as number, group: "Capital 资本结构" },
  { key: "facility_fee", label: "贷款手续费", type: "percent", default: d.facility_fee as number, group: "Capital 资本结构" },
  { key: "investor_equity", label: "投资人股本", type: "currency", unit: "AUD", default: d.investor_equity as number, group: "Capital 资本结构", help: "开发商股本 = 总股本 − 投资人" },

  // Tax / Distribution
  { key: "cit", label: "经营所得税 CIT", type: "percent", default: d.cit as number, group: "Tax 税与分配" },
  { key: "withholding_tax", label: "预提税", type: "percent", default: d.withholding_tax as number, group: "Tax 税与分配" },
  { key: "trading_tax", label: "交易税", type: "percent", default: d.trading_tax as number, group: "Tax 税与分配" },
  { key: "distributed_via_trading", label: "经贸易分配比例", type: "percent", default: d.distributed_via_trading as number, group: "Tax 税与分配" },
  { key: "retained_onshore", label: "境内留存比例", type: "percent", default: d.retained_onshore as number, group: "Tax 税与分配" },
];

const outputs: OutputSpec[] = [
  { key: "unlevered_irr", label: "无杠杆 IRR", format: "pct", emphasis: true },
  { key: "levered_irr", label: "杠杆 IRR", format: "pct", emphasis: true },
  { key: "investor_irr", label: "投资人 IRR", format: "pct", emphasis: true },
  { key: "unlevered_moic", label: "无杠杆 MOIC", format: "x" },
  { key: "levered_moic", label: "杠杆 MOIC", format: "x" },
  { key: "investor_moic", label: "投资人 MOIC", format: "x" },
  { key: "developer_irr", label: "开发商 IRR", format: "pct" },
  { key: "developer_moic", label: "开发商 MOIC", format: "x" },
  { key: "total_cost", label: "总成本", format: "currency" },
  { key: "exit_proceeds", label: "退出收入", format: "currency" },
  { key: "loan_amount", label: "贷款额", format: "currency" },
  { key: "total_equity_levered", label: "杠杆总股本", format: "currency" },
  { key: "financing_costs", label: "财务费用", format: "currency" },
];

export const msm: ModelDefinition = {
  id: "msm",
  name: "MSM 开发销售型项目（UW Model）",
  currency: "AUD",
  description: "公寓+零售开发销售项目承销模型：成本→现金流→XIRR→利润瀑布，输出无杠杆/杠杆/投资人回报与敏感性。",
  inputs,
  outputs,
  compute: computeMsm,
};
