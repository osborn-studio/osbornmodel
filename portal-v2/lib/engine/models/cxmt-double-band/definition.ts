/**
 * WP-25：equity.cxmt-double-band 双路径引擎的本地契约（规格 §8.1–8.5）。
 *
 * 所有 CXMT 专属类型、常量都留在这个本地模块集合内，不修改共享
 * lib/engine/types.ts / validate.ts / registry——本引擎目前不进共享注册表，
 * 这是 engine-only commit。公式证据 = WP-24 characterization
 * （catalog-publish .../cxmt-double-band，黄金 fixture 18.8925/24.2112）。
 */

import type { ComputeResult } from "../../types";

/** 区间规则版本：v1 = 排序包络，禁止隐藏加权平均（规格 §8.2）。 */
export const CXMT_BAND_RULE = "ordered-envelope-v1" as const;
/** 引擎输出版本；随公式或输出结构变更递增。 */
export const CXMT_ENGINE_VERSION = "1.0.0";
/** 输入 schema 版本（normalized_inputs 的结构）。 */
export const CXMT_INPUT_SCHEMA_VERSION = "osborn.cxmt-double-band.inputs.v1";

export const CXMT_ALLOWED_TOP_KEYS = [
  "currency",
  "unit_flow",
  "unit_shares",
  "unit_per_share",
  "periods",
  "discount_convention",
  "shared",
  "cycle",
  "paradigm",
] as const;

/**
 * shared 命名空间只承载身份/资本结构（netDebt、shares、currentPrice）。
 * 折现输入是路径本地的：cycle.wacc/g 与 paradigm.wacc/g 各自必填，
 * 不存在 shared.wacc / shared.g，也没有任何跨路径回落。
 */
export const CXMT_ALLOWED_SHARED_KEYS = ["netDebt", "shares", "currentPrice"] as const;

export const CXMT_ALLOWED_CYCLE_KEYS = ["fcff", "terminalNormalizedFcff", "wacc", "g", "fcffScale"] as const;

export const CXMT_ALLOWED_PARADIGM_KEYS = [
  "revenue",
  "grossMargin",
  "opexRatio",
  "tax",
  "da",
  "capex",
  "wcRatio",
  "terminalGrossMargin",
  "minorityInterestRatio",
  "wacc",
  "g",
] as const;

/** 源工作簿自带的单位/币种约定（CNY 体系），输入必须与之逐项一致。 */
export const CXMT_CANONICAL_UNITS = {
  currency: "CNY",
  unit_flow: "亿元",
  unit_shares: "亿股",
  unit_per_share: "元/股",
  discount_convention: "mid-year",
} as const;

/**
 * 期间标签是身份绑定（identity-bound）的：必须与 characterization 的
 * FY2026E..FY2035E 逐项、按序完全相等，而非任意等长字符串。
 */
export const CXMT_CANONICAL_PERIODS = [
  "FY2026E",
  "FY2027E",
  "FY2028E",
  "FY2029E",
  "FY2030E",
  "FY2031E",
  "FY2032E",
  "FY2033E",
  "FY2034E",
  "FY2035E",
] as const;

/** 身份/资本结构共享输入（折现输入不在此列）。 */
export interface CxmtSharedInputs {
  netDebt: number;
  shares: number;
  currentPrice?: number;
}

/** 周期路径输入（DCF_Valuation 行系）。wacc/g 为本路径必填。 */
export interface CxmtCycleInputs {
  fcff: number[];
  terminalNormalizedFcff: number;
  wacc: number;
  g: number;
  fcffScale?: number;
}

/** 范式路径输入（Paradigm_Band 行系）。wacc/g 为本路径必填。 */
export interface CxmtParadigmInputs {
  revenue: number[];
  grossMargin: number[];
  opexRatio: number;
  tax: number[];
  da: number[];
  capex: number[];
  wcRatio: number;
  terminalGrossMargin: number;
  minorityInterestRatio: number;
  wacc: number;
  g: number;
}

export interface CxmtInputs {
  currency: string;
  unit_flow: string;
  unit_shares: string;
  unit_per_share: string;
  periods: string[];
  discount_convention: string;
  shared: CxmtSharedInputs;
  cycle: CxmtCycleInputs;
  paradigm: CxmtParadigmInputs;
}

export interface CxmtValidationError {
  code:
    | "INPUT_NOT_OBJECT"
    | "UNKNOWN_INPUT_KEY"
    | "UNIT_MISMATCH"
    | "PERIOD_MISMATCH"
    | "NON_FINITE"
    | "SEQUENCE_LENGTH_MISMATCH"
    | "SHARES_NOT_POSITIVE"
    | "WACC_NOT_GREATER_THAN_G"
    | "WACC_OUT_OF_RANGE"
    | "RATIO_OUT_OF_RANGE";
  path: string;
  message: string;
}

/** 周期路径生效输入回显（含缩放后的 fcff/终值 FCFF；数组为独立副本）。 */
export interface CxmtCycleEffectiveInputs {
  fcff: number[];
  terminalNormalizedFcff: number;
  wacc: number;
  g: number;
  fcffScale: number;
}

/** 范式路径生效输入回显（数组为独立副本）。 */
export interface CxmtParadigmEffectiveInputs {
  revenue: number[];
  grossMargin: number[];
  opexRatio: number;
  tax: number[];
  da: number[];
  capex: number[];
  wcRatio: number;
  terminalGrossMargin: number;
  minorityInterestRatio: number;
  wacc: number;
  g: number;
}

/** 单条路径的中间量与估值桥公共骨架（规格 §8.3：先独立，后汇总）。 */
interface CxmtPathResultBase {
  /** 折现前 FCFF 序列（cycle 为缩放后值）。 */
  fcff: number[];
  pv: number[];
  intermediates: Record<string, unknown>;
  intermediateHash: string;
  sumPvFcff: number;
  terminalValue: number;
  pvTerminal: number;
  enterpriseValue: number;
  equityValue: number;
  perShare: number;
  terminalShareOfEv: number;
}

export interface CyclePathResult extends CxmtPathResultBase {
  inputs: CxmtCycleEffectiveInputs;
}

export interface ParadigmPathResult extends CxmtPathResultBase {
  inputs: CxmtParadigmEffectiveInputs;
  netIncome: number[];
  deltaWc: number[];
  terminalAdjustment: number;
}

export interface CxmtAuditCheck {
  id: string;
  scope: "source" | "engine" | "run";
  severity: "info" | "warning" | "error";
  status: "pass" | "fail" | "not-run";
  observed?: number | string | boolean;
  message: string;
  blocking: boolean;
}

export interface CxmtWarning {
  code: string;
  message: string;
}

export interface CxmtProvenance {
  schema: string;
  fixture_kind: string;
  sourceFiles: { file: string; sha256: string }[];
  canonicalLocation: string;
  extractionScript: string;
  extractionVersion: string;
}

/**
 * 引擎权威结果。extends ComputeResult（共享契约，不改共享 types.ts）：
 * 结构化富结果之上叠加通用投影（outputs/cashflow/cashflowSeries/
 * sensitivity/waterfall + warnings:string[]），使 computeCxmtDoubleBand
 * 可直接赋给 ModelDefinition.compute，无需包装或放宽其它引擎。
 *
 *  - warnings：ComputeResult 契约的 string[]，投影 structuredWarnings 的
 *    用户可见 message（编译期由本 interface 的 extends 保证兼容）。
 *  - structuredWarnings：CXMT 结构化告警（code+message）的加性保留，
 *    审计/UI 消费方使用，不进共享契约。
 *  - sensitivity：恒为空数组——WP-25 为 engine-only 双路径 DCF，
 *    SensitivityGrid.metric 仅允许 "irr"|"moic"（基金 IRR/MOIC 语义），
 *    不适用于 equity 每股估值，显式文档化为「不适用」而非缺省。
 *  - waterfall：恒为空数组——开发瀑布分层为不动产基金语义，本引擎不适用。
 */
export interface CxmtResult extends ComputeResult {
  cycle: CyclePathResult;
  paradigm: ParadigmPathResult;
  confirmedBand: {
    lower: number;
    upper: number;
    rule: typeof CXMT_BAND_RULE;
  };
  checks: CxmtAuditCheck[];
  warnings: string[];
  structuredWarnings: CxmtWarning[];
  knownLimits: string[];
  provenance: CxmtProvenance;
  engineVersion: string;
  inputSchemaVersion: string;
  /** 确定性本地同步内容哈希（算法见 compute.ts），同版本同输入必相同（CX-R-001）。 */
  outputHash: string;
}

/** 校验失败时由 compute 抛出，errors 汇总全部 fail-closed 违规。 */
export class CxmtInputError extends Error {
  readonly errors: CxmtValidationError[];

  constructor(errors: CxmtValidationError[]) {
    super(`cxmt-double-band input validation failed: ${errors.map((e) => `${e.path} [${e.code}] ${e.message}`).join("; ")}`);
    this.name = "CxmtInputError";
    this.errors = errors;
  }
}
