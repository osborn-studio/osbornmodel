import type { InputField, ModelDefinition, OutputSpec } from "../../types";
import { computeValuationModelCore, VALUATION_MODEL_CORE_DEFAULTS } from "./compute";

/**
 * 通用估值核心模型：从 valuation-workbench 的 generic-dcf 七表模板抽象而来。
 * 支持两种输入模式：
 *  - assumption：假设驱动（收入增速/利润率/再投资比率）→ 自建 FCFF；
 *  - statement：直接给预测期 FCFF 序列（逗号/分号分隔）。
 * 所有公式保留在 compute.ts，不进入 UI 层。
 */

const inputs: InputField[] = [
  // ---- 模式与 DCF 假设 ----
  {
    key: "mode",
    label: "输入模式",
    type: "select",
    default: "assumption",
    group: "估值假设",
    options: [
      { value: "assumption", label: "假设驱动（七表模板）" },
      { value: "statement", label: "报表 FCFF 序列" },
    ],
    help: "assumption 由增速/利润率自建 FCFF；statement 直接粘贴预测期 FCFF",
  },
  { key: "wacc", label: "WACC", type: "percent", default: 0.1, group: "估值假设", min: 0.001, max: 0.5, help: "加权平均资本成本（折现率）" },
  { key: "terminalGrowth", label: "永续增长 g", type: "percent", default: 0.025, group: "估值假设", min: -0.1, max: 0.1 },
  { key: "netDebt", label: "净债务", type: "number", unit: "亿元", default: 100, group: "估值假设", help: "有息负债 − 现金，负数=净现金" },
  { key: "shares", label: "总股本", type: "number", unit: "亿股", default: 100, group: "估值假设", min: 0.01 },
  { key: "baseYear", label: "预测起始年", type: "integer", default: 2026, group: "估值假设", min: 1990, max: 2200 },
  { key: "openingCash", label: "期初现金", type: "number", unit: "亿元", default: 100, group: "估值假设", help: "用于现金桥校验（期初现金 + ΣFCFF = 期末现金）" },

  // ---- assumption 模式（七表模板假设）----
  { key: "baseRevenue", label: "基期收入", type: "number", unit: "亿元", default: 1000, group: "经营假设", min: 0, dependsOn: "mode", dependsValue: "assumption" },
  { key: "forecastYears", label: "预测年数", type: "number", default: 5, group: "经营假设", min: 3, max: 15, step: 1, dependsOn: "mode", dependsValue: "assumption" },
  { key: "revenueGrowth", label: "收入增速", type: "percent", default: 0.08, group: "经营假设", min: -0.9, max: 2, dependsOn: "mode", dependsValue: "assumption" },
  { key: "grossMargin", label: "毛利率", type: "percent", default: 0.45, group: "经营假设", min: 0, max: 1, dependsOn: "mode", dependsValue: "assumption" },
  { key: "opexRatio", label: "经营费用率", type: "percent", default: 0.25, group: "经营假设", min: 0, max: 1, dependsOn: "mode", dependsValue: "assumption" },
  { key: "taxRate", label: "税率", type: "percent", default: 0.2, group: "经营假设", min: 0, max: 0.6, dependsOn: "mode", dependsValue: "assumption" },
  { key: "daRatio", label: "D&A / 收入", type: "percent", default: 0.04, group: "经营假设", min: 0, max: 1, dependsOn: "mode", dependsValue: "assumption" },
  { key: "capexRatio", label: "CapEx / 收入", type: "percent", default: 0.05, group: "经营假设", min: 0, max: 1, dependsOn: "mode", dependsValue: "assumption" },
  { key: "wcRatio", label: "ΔWC 系数", type: "percent", default: 0.02, group: "经营假设", min: 0, max: 1, dependsOn: "mode", dependsValue: "assumption" },

  // ---- statement 模式（报表 FCFF 序列）----
  // 无 options 的 select 在共享 buildSchema 中退化为自由字符串校验，用于承载 FCFF 序列文本
  { key: "statementFcff", label: "预测期 FCFF 序列", type: "select", default: "", group: "报表输入", dependsOn: "mode", dependsValue: "statement", help: "逗号或分号分隔的年度 FCFF（亿元），3–15 期，如 120, 180, 240" },
];

const outputs: OutputSpec[] = [
  { key: "perShare", label: "每股价值", format: "currency", emphasis: true },
  { key: "equityValue", label: "股权价值", format: "currency", emphasis: true },
  { key: "enterpriseValue", label: "企业价值 EV", format: "currency", emphasis: true },
  { key: "pvExplicitFcff", label: "PV(明确期 FCFF)", format: "currency" },
  { key: "pvTerminal", label: "PV(终值)", format: "currency" },
  { key: "terminalPctEv", label: "终值 / EV", format: "pct" },
  { key: "forecastYears", label: "预测年数", format: "number" },
  { key: "wacc", label: "WACC", format: "pct" },
  { key: "terminalGrowth", label: "永续增长 g", format: "pct" },
  // ---- 校验输出（0 = 通过，否则为偏差幅度）----
  { key: "balanceSheetDelta", label: "三表配平偏差(资产−负债−权益)", format: "number" },
  { key: "cashBridgeDelta", label: "现金桥偏差(期末现金残差)", format: "number" },
];

export const valuationModelCore: ModelDefinition = {
  id: "valuation-model-core",
  name: "通用估值核心 FCFF DCF",
  currency: "CNY",
  description:
    "从 valuation-workbench 七表模板抽取的通用 FCFF 引擎：假设驱动或报表 FCFF 序列两种输入，mid-year 折现 + Gordon 终值，输出 EV→股权价值→每股价值，附三表配平与现金桥校验；来源工作簿预测期资产负债表校验未通过仅作非阻断提示。金额单位：¥亿。",
  inputs,
  outputs,
  compute: computeValuationModelCore,
};

export { VALUATION_MODEL_CORE_DEFAULTS };
