import type { InputField, ModelDefinition, OutputSpec } from "../../types";
import { computeBlthDcf } from "./compute";
import { BLTH_DEFAULTS } from "./defaults";

const d = BLTH_DEFAULTS;

const inputs: InputField[] = [
  // DCF 假设
  { key: "wacc", label: "WACC", type: "percent", default: d.wacc as number, group: "DCF 假设", help: "加权平均资本成本（折现率）" , min: 0.001, max: 0.5 },
  { key: "g", label: "永续增长率 g", type: "percent", default: d.g as number, group: "DCF 假设", help: "Gordon 终值永续增长" , min: 0, max: 0.45 },
  { key: "shares", label: "总股本", type: "number", unit: "亿股", default: d.shares as number, group: "DCF 假设" , min: 0.0001, max: 1000 },
  { key: "tax_rate", label: "所得税率", type: "percent", default: d.tax_rate as number, group: "DCF 假设" , min: 0, max: 0.99 },
  { key: "net_debt_adj", label: "净负债调整", type: "number", unit: "亿元", default: d.net_debt_adj as number, group: "DCF 假设", help: "加到 EV→股权价值（有息负债−现金，负数=净现金）" },
  { key: "hk_ipo", label: "港股 IPO 增厚", type: "number", unit: "亿元", default: d.hk_ipo as number, group: "DCF 假设" },

  // 经营假设
  { key: "gross_margin", label: "毛利率", type: "percent", default: d.gross_margin as number, group: "经营假设" , min: 0, max: 1 },
  { key: "sga_pct", label: "销售费用率", type: "percent", default: d.sga_pct as number, group: "经营假设" , min: 0, max: 1 },
  { key: "mgmt_pct", label: "管理费用率", type: "percent", default: d.mgmt_pct as number, group: "经营假设" , min: 0, max: 1 },
  { key: "rd_pct", label: "研发费用率(2029+)", type: "percent", default: d.rd_pct as number, group: "经营假设", help: "2026-2028 用内置绝对值，2029 起按收入比" , min: 0, max: 1 },
  { key: "exchange", label: "汇率 USD→CNY", type: "number", default: d.exchange as number, group: "经营假设" , min: 0.0001, max: 100 },
  { key: "generics_base", label: "仿制药起始收入", type: "number", unit: "亿元", default: d.generics_base as number, group: "经营假设", help: "2026 起点，后续按内置递减序列缩放" , min: 0, max: 1000 },

  // 每适应症（ceiling 峰值市占率 + launchPrice 上市价）
  { key: "cn_nsclc_ceiling", label: "CN肺癌 峰值市占率", type: "percent", default: d.cn_nsclc_ceiling as number, group: "CN 非小细胞肺癌" , min: 0, max: 1 },
  { key: "cn_nsclc_launchPrice", label: "CN肺癌 年治疗费", type: "number", unit: "元", default: d.cn_nsclc_launchPrice as number, group: "CN 非小细胞肺癌" , min: 1, max: 100000000 },
  { key: "cn_breast_ceiling", label: "CN乳腺癌 峰值市占率", type: "percent", default: d.cn_breast_ceiling as number, group: "CN 乳腺癌" , min: 0, max: 1 },
  { key: "cn_breast_launchPrice", label: "CN乳腺癌 年治疗费", type: "number", unit: "元", default: d.cn_breast_launchPrice as number, group: "CN 乳腺癌" , min: 1, max: 100000000 },
  { key: "cn_npc_ceiling", label: "CN鼻咽癌 峰值市占率", type: "percent", default: d.cn_npc_ceiling as number, group: "CN 鼻咽癌" , min: 0, max: 1 },
  { key: "cn_npc_launchPrice", label: "CN鼻咽癌 年治疗费", type: "number", unit: "元", default: d.cn_npc_launchPrice as number, group: "CN 鼻咽癌" , min: 1, max: 100000000 },
  { key: "us_nsclc_ceiling", label: "US肺癌 峰值市占率", type: "percent", default: d.us_nsclc_ceiling as number, group: "US 非小细胞肺癌" , min: 0, max: 1 },
  { key: "us_nsclc_launchPrice", label: "US肺癌 年治疗费", type: "number", unit: "$", default: d.us_nsclc_launchPrice as number, group: "US 非小细胞肺癌", help: "美元价，按汇率换算" , min: 1, max: 100000000 },
  { key: "us_breast_ceiling", label: "US乳腺癌 峰值市占率", type: "percent", default: d.us_breast_ceiling as number, group: "US 乳腺癌" , min: 0, max: 1 },
  { key: "us_breast_launchPrice", label: "US乳腺癌 年治疗费", type: "number", unit: "$", default: d.us_breast_launchPrice as number, group: "US 乳腺癌", help: "美元价，按汇率换算" , min: 1, max: 100000000 },
];

const outputs: OutputSpec[] = [
  { key: "per_share", label: "每股价值", format: "currency", emphasis: true },
  { key: "equity_value", label: "股权价值", format: "currency", emphasis: true },
  { key: "ev", label: "企业价值 EV", format: "currency", emphasis: true },
  { key: "peak_revenue", label: "峰值收入(2034)", format: "currency", emphasis: true },
  { key: "cn_peak", label: "CN 区峰值", format: "currency" },
  { key: "us_peak", label: "US 区峰值", format: "currency" },
  { key: "pv_fcf", label: "PV(明确期 FCF)", format: "currency" },
  { key: "pv_terminal", label: "PV(终值)", format: "currency" },
  { key: "tv", label: "终值 TV", format: "currency" },
  { key: "wacc", label: "WACC", format: "pct" },
  { key: "implied_npv_2034rev", label: "EV / 2034收入", format: "x" },
];

export const blthDcf: ModelDefinition = {
  id: "blth-dcf",
  name: "百利天恒 综合 DCF 估值",
  currency: "CNY",
  description:
    "百利天恒（688506）创新药 BL-B01D1/iza-bren EGFR×HER3 双抗 ADC 自下而上 DCF：5 适应症（CN 肺癌/乳腺癌/鼻咽癌 + US 肺癌/乳腺癌）经流行病学→亚型→治疗线→市占率爬坡→年治疗费(含 NRDL/IRA 降价)构建收入，叠加仿制药与三表 OpModel→净利润，CapEx/D&A/ΔWC 得自由现金流，mid-year DCF + Gordon 终值输出 EV→股权价值→每股价值与 WACC×g 敏感性。金额单位：¥亿。",
  inputs,
  outputs,
  compute: computeBlthDcf,
};
