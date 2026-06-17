import type { InputField, ModelDefinition, OutputSpec } from "../../types";
import { computeDcIdc } from "./compute";
import { DC_DEFAULTS } from "./defaults";

const d = DC_DEFAULTS;

const inputs: InputField[] = [
  // 规模与能效
  { key: "it_load_mw", label: "总 IT 负荷", type: "number", unit: "MW", default: d.it_load_mw as number, group: "Scale 规模与能效" },
  { key: "pue", label: "电能使用效率 PUE", type: "number", default: d.pue as number, group: "Scale 规模与能效", help: "总耗电 / IT 耗电" },

  // 投资
  { key: "build_cost_per_mw", label: "单 MW 建设投资", type: "number", unit: "万元/MW", default: d.build_cost_per_mw as number, group: "CapEx 投资", help: "含机电，不含 IT 设备" },
  { key: "it_capex_per_mw", label: "IT 设备投资", type: "number", unit: "万元/MW", default: d.it_capex_per_mw as number, group: "CapEx 投资", help: "0 表示客户自带" },
  { key: "land_cost", label: "土地+前期", type: "number", unit: "万元", default: d.land_cost as number, group: "CapEx 投资", help: "一次性投入" },

  // 工期与运营节奏
  { key: "construction_years", label: "建设期", type: "integer", unit: "年", default: d.construction_years as number, group: "Timing 工期" },
  { key: "hold_years", label: "运营持有期", type: "integer", unit: "年", default: d.hold_years as number, group: "Timing 工期" },
  { key: "ramp_years", label: "上架率爬坡年数", type: "integer", unit: "年", default: d.ramp_years as number, group: "Timing 工期", help: "爬坡至稳定上架率所需年数" },
  { key: "stable_occupancy", label: "稳定上架率", type: "percent", default: d.stable_occupancy as number, group: "Timing 工期" },

  // 收入与运营
  { key: "rent_per_kw_month", label: "机柜租金", type: "number", unit: "元/kW/月", default: d.rent_per_kw_month as number, group: "Revenue 收入与运营", help: "按 IT 负荷计" },
  { key: "electricity_price", label: "电价", type: "number", unit: "元/kWh", default: d.electricity_price as number, group: "Revenue 收入与运营" },
  { key: "power_resale_margin", label: "转售电费毛利率", type: "percent", default: d.power_resale_margin as number, group: "Revenue 收入与运营", help: "0 表示电费全转嫁无利润" },
  { key: "opex_pct_of_revenue", label: "运维 OpEx 占收入比", type: "percent", default: d.opex_pct_of_revenue as number, group: "Revenue 收入与运营" },

  // 融资
  { key: "ltv", label: "贷款比例 LTV", type: "percent", default: d.ltv as number, group: "Financing 融资" },
  { key: "loan_rate", label: "贷款年利率", type: "percent", default: d.loan_rate as number, group: "Financing 融资" },
  { key: "loan_term_years", label: "贷款期限", type: "integer", unit: "年", default: d.loan_term_years as number, group: "Financing 融资" },

  // 税与退出
  { key: "tax_rate", label: "所得税率", type: "percent", default: d.tax_rate as number, group: "Exit & Tax 退出与税" },
  { key: "exit_cap_rate", label: "退出资本化率", type: "percent", default: d.exit_cap_rate as number, group: "Exit & Tax 退出与税", help: "退出价 = 稳定期 NOI ÷ cap rate" },
];

const outputs: OutputSpec[] = [
  { key: "levered_irr", label: "杠杆 IRR", format: "pct", emphasis: true },
  { key: "unlevered_irr", label: "无杠杆 IRR", format: "pct" },
  { key: "moic", label: "股本倍数 MOIC", format: "x", emphasis: true },
  { key: "yoc_stable", label: "稳定期 YoC", format: "pct", emphasis: true },
  { key: "ebitda_margin", label: "EBITDA 利润率", format: "pct" },
  { key: "payback_years", label: "回本年限", format: "number" },
  { key: "stable_noi", label: "稳定期 NOI", format: "currency" },
  { key: "exit_value", label: "退出估值", format: "currency" },
  { key: "capex_total", label: "总投资", format: "currency" },
  { key: "equity", label: "股本", format: "currency" },
  { key: "loan", label: "贷款", format: "currency" },
];

export const dcIdc: ModelDefinition = {
  id: "dc-idc",
  name: "数据中心（IDC）开发持有",
  currency: "CNY",
  description:
    "数据中心/IDC 投资测算：按 IT 负荷与 PUE 推算建设投资、机柜租金与转售电费收入，含上架率爬坡、先息后本融资与资本化率退出，输出无杠杆/杠杆 IRR、MOIC、稳定期 YoC 与回本年限。金额单位：万元。",
  inputs,
  outputs,
  compute: computeDcIdc,
};
