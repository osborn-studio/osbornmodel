import type { ModelDefinition, OutputSpec } from "../../types";
import { computeValuationModelCore, VALUATION_MODEL_CORE_DEFAULTS } from "./compute";
import { toSharedInputFields, type CoreInputField } from "./fields";

/**
 * 通用估值核心模型（0.10.0：真·三表 roll-forward）。
 * 支持两种输入模式：
 *  - assumption：假设驱动（收入增速/利润率/再投资比率）→ 自建 FCFF；
 *  - statement：六个显式报表序列（FCFF/收入/EBIT/D&A/CapEx/ΔWC，text-series），
 *    引擎校验 FCFF 勾稽一致性后输出同一套三表日程。
 * 文本序列输入为一等 `text-series` 字段类型：定义在 Core 本地契约 ./fields.ts
 * （CoreFieldType ∪ 共享 FieldType），不借用「无 options 的 select」退化路径，
 * 也不放宽共享 lib/engine/types.ts（sharedEngineDigest 保持 d0ce623 不变）。
 * 所有公式保留在 compute.ts，不进入 UI 层。
 */

const inputs: CoreInputField[] = [
  // ---- 模式与 DCF 假设 ----
  {
    key: "mode",
    label: "输入模式",
    type: "select",
    default: "assumption",
    group: "估值假设",
    options: [
      { value: "assumption", label: "假设驱动（七表模板）" },
      { value: "statement", label: "报表序列（六序列勾稽）" },
    ],
    help: "assumption 由增速/利润率自建 FCFF；statement 提交六个报表序列并校验勾稽",
  },
  { key: "wacc", label: "WACC", type: "percent", default: 0.1, group: "估值假设", min: 0.001, max: 0.5, help: "加权平均资本成本（折现率）；敏感性网格坐标被约束在该声明边界内" },
  { key: "terminalGrowth", label: "永续增长 g", type: "percent", default: 0.025, group: "估值假设", min: -0.1, max: 0.1 },
  { key: "netDebt", label: "净债务", type: "number", unit: "亿元", default: 100, group: "估值假设", help: "有息负债 − 现金，负数=净现金；期初债务 = 净债务 + 期初现金" },
  { key: "shares", label: "总股本", type: "number", unit: "亿股", default: 100, group: "估值假设", min: 0.01 },
  { key: "baseYear", label: "预测起始年", type: "integer", default: 2026, group: "估值假设", min: 1990, max: 2200 },
  { key: "openingCash", label: "期初现金", type: "number", unit: "亿元", default: 100, group: "估值假设", help: "现金桥与三表 roll-forward 的期初现金" },

  // ---- 期初资产负债表（0.10.0）：必须配平（fail-closed） ----
  { key: "openingPpe", label: "期初 PP&E", type: "number", unit: "亿元", default: 500, group: "期初资产负债表", min: 0, help: "期初固定资产净值；逐期 PP&E = 上期 + CapEx − D&A" },
  { key: "openingWorkingCapital", label: "期初营运资本", type: "number", unit: "亿元", default: 40, group: "期初资产负债表", min: 0, help: "期初应收+存货−应付；逐期营运资本 = 上期 + ΔWC" },
  { key: "openingEquity", label: "期初权益", type: "number", unit: "亿元", default: 440, group: "期初资产负债表", help: "必须等于期初现金+PP&E+营运资本−期初债务（净债务+期初现金），否则拒绝计算" },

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

  // ---- statement 模式（0.10.0）：六个显式报表序列（一等 text-series 字段类型） ----
  { key: "statementFcff", label: "预测期 FCFF 序列", type: "text-series", default: "164; 179; 194; 209; 224", group: "报表输入", dependsOn: "mode", dependsValue: "statement", help: "逗号或分号分隔的年度 FCFF（亿元），3–15 期；须满足 EBIT×(1−税率)+D&A−CapEx−ΔWC" },
  { key: "statementRevenue", label: "预测期收入序列", type: "text-series", default: "1100; 1200; 1300; 1400; 1500", group: "报表输入", dependsOn: "mode", dependsValue: "statement", help: "逗号或分号分隔的年度收入（亿元），期数与其余序列一致" },
  { key: "statementEbit", label: "预测期 EBIT 序列", type: "text-series", default: "220; 240; 260; 280; 300", group: "报表输入", dependsOn: "mode", dependsValue: "statement", help: "逗号或分号分隔的年度 EBIT（亿元）" },
  { key: "statementDa", label: "预测期 D&A 序列", type: "text-series", default: "50; 55; 60; 65; 70", group: "报表输入", dependsOn: "mode", dependsValue: "statement", help: "逗号或分号分隔的年度折旧摊销（亿元）" },
  { key: "statementCapex", label: "预测期 CapEx 序列", type: "text-series", default: "60; 66; 72; 78; 84", group: "报表输入", dependsOn: "mode", dependsValue: "statement", help: "逗号或分号分隔的年度资本开支（亿元）" },
  { key: "statementDeltaWc", label: "预测期 ΔWC 序列", type: "text-series", default: "2; 2; 2; 2; 2", group: "报表输入", dependsOn: "mode", dependsValue: "statement", help: "逗号或分号分隔的年度营运资本变动（亿元）" },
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
  { key: "endingCash", label: "期末现金", format: "currency" },
  { key: "openingBalanceDelta", label: "期初配平残差", format: "number" },
];

export const valuationModelCore: ModelDefinition = {
  id: "valuation-model-core",
  name: "通用估值核心 FCFF DCF",
  currency: "CNY",
  description:
    "从 valuation-workbench 七表模板抽取的通用 FCFF 引擎（0.10.0 真·三表）：假设驱动或六序列报表输入两种模式，mid-year 折现 + Gordon 终值，输出 EV→股权价值→每股价值；引擎内显式资产负债表/现金流量表 roll-forward（营运资本、PP&E、留存收益、现金、显式循环贷记），期初余额不配平即拒绝；三表配平与现金桥独立校验，WACC×g 敏感性为版本化输出。来源工作簿预测期资产负债表校验未通过仅作非阻断提示。金额单位：¥亿。",
  inputs: toSharedInputFields(inputs),
  outputs,
  // 本地安全适配：0.10.0 的版本化输出（可空敏感性格点 / schedules）在 Core 本地
  // 结果类型上声明（见 compute.ts），共享 ComputeResult 面按恒等投影收窄。
  compute: computeValuationModelCore as unknown as ModelDefinition["compute"],
};

export { VALUATION_MODEL_CORE_DEFAULTS };
