import type { ComputeResult, Inputs, ModelDefinition } from "../../types";
import { parseNumericSeries } from "./validation";
import {
  VALUATION_MODEL_CORE_DEFAULTS,
  type CoreSchedulesV2,
  type CoreSensitivityGrid,
  type ValuationModelCoreResult,
} from "./compute";

/**
 * WP-23：valuation-model-core 审计层（0.10.0，规格 §5.5/§5.6，ADR-VS-004）。
 *
 * 只读校验与证据组装，不含任何估值公式：数值与三表日程全部取自 compute.ts
 * （0.10.0 版本化输出）。本模块经 registry 组装进生产 compute 路径（attachCoreAudit），
 * 因此属于 0.10.0 engineArtifactDigest 的制品闭包（tests/support/engineDigest.ts
 * 纳入本文件；一处字节改动都会改变摘要）。
 */

export interface CoreAuditCheck {
  id: string;
  scope: "source" | "engine" | "run";
  severity: "info" | "warning" | "error";
  status: "pass" | "fail" | "not-run";
  observed?: number | string | boolean;
  expected?: number | string | boolean;
  tolerance?: number;
  message: string;
  blocking: boolean;
}

export interface CoreWarning {
  code: string;
  message: string;
}

export interface CoreSourceLimitation {
  id: string;
  title: string;
  locator: string;
  accessScope: "private-release";
  note: string;
}

/** 引擎结果附加审计元数据（对 0.10.0 版本化 ComputeResult 做 additive 扩展；
 * sensitivity 为 Core 本地可空类型，对共享 ComputeResult 面做恒等适配）。 */
export interface CoreComputeResult extends Omit<ValuationModelCoreResult, "sensitivity"> {
  sensitivity: CoreSensitivityGrid[];
  checks: CoreAuditCheck[];
  structuredWarnings: CoreWarning[];
  sources: CoreSourceLimitation[];
  /** 三表 / DCF 日程（0.10.0 起为版本化输出，compute 结果引用，零重算）。 */
  schedules: CoreSchedulesV2;
  /** WACC × 永续增长敏感性矩阵（0.10.0 起为版本化输出，可空格点）。 */
  sensitivityGrid: CoreSensitivityGrid;
}

export const CORE_SOURCE_ID = "valuation-workbench-seven-sheet";

export const CORE_SOURCES: CoreSourceLimitation[] = [
  {
    id: CORE_SOURCE_ID,
    title: "估值工作台 generic-dcf 七表模板（源工作簿）",
    locator: "私有内部模板（预测期三表 + DCF 假设表）",
    accessScope: "private-release",
    note: "源工作簿的预测期资产负债表校验未通过；本引擎为其公式的干净重建（非阻断提示，不代表已修复来源文件）。引擎未做 Excel 黄金回归（ADR-004 characterization-only）。",
  },
];

/** 终值集中度阈值（与 blth-dcf §9.3 口径一致：>85% 警告；>95% 更强提示）。 */
export const TERMINAL_SHARE_WARN_THRESHOLD = 0.85;
export const TERMINAL_SHARE_CRITICAL_THRESHOLD = 0.95;

/** 配平类校验容差（compute 输出按 1e-9 舍入）。 */
const BALANCE_TOLERANCE = 1e-6;

// 未提供的输入回落到 0.10.0 发布默认值（与 compute.ts 的 {...DEFAULTS, ...raw} 同一口径）。
function num(inputs: Inputs, key: string): number {
  const v = inputs[key] ?? VALUATION_MODEL_CORE_DEFAULTS[key];
  return typeof v === "string" ? parseFloat(v) : Number(v);
}

function str(inputs: Inputs, key: string): string {
  return String(inputs[key] ?? VALUATION_MODEL_CORE_DEFAULTS[key] ?? "");
}

/** 结构化跨字段违规：code 为 WP-01 错误码目录中的稳定错误码。 */
export interface CoreCrossFieldViolation {
  key: string;
  code: "WACC_NOT_GREATER_THAN_G" | "SHARES_NOT_POSITIVE" | "INPUT_INVALID";
  message: string;
}

const STATEMENT_SERIES_KEYS = [
  "statementFcff",
  "statementRevenue",
  "statementEbit",
  "statementDa",
  "statementCapex",
  "statementDeltaWc",
] as const;

/**
 * 跨字段/模式级校验（compute 前置，durable 与非 durable 边界同一套规则）。
 * 单字段 min/max 由 definition.ts 的 InputField 声明、lib/engine/validate.ts 强制；
 * 此处只做需要跨输入关系或序列解析的规则。
 */
export function crossValidateCoreInputs(inputs: Inputs): CoreCrossFieldViolation[] {
  const errors: CoreCrossFieldViolation[] = [];
  const mode = str(inputs, "mode");
  const wacc = num(inputs, "wacc");
  const g = num(inputs, "terminalGrowth");
  const shares = num(inputs, "shares");

  if (!Number.isFinite(wacc) || !Number.isFinite(g) || wacc <= g) {
    errors.push({
      key: "wacc",
      code: "WACC_NOT_GREATER_THAN_G",
      message: `wacc: WACC 必须大于永续增长率 g（wacc=${wacc}, terminalGrowth=${g}）`,
    });
  }
  if (!Number.isFinite(shares) || shares <= 0) {
    errors.push({
      key: "shares",
      code: "SHARES_NOT_POSITIVE",
      message: `shares: 总股本必须为正数（shares=${shares}）`,
    });
  }
  if (mode !== "assumption" && mode !== "statement") {
    errors.push({
      key: "mode",
      code: "INPUT_INVALID",
      message: `mode: 输入模式必须是 assumption 或 statement（当前 ${mode}）`,
    });
  }
  if (mode === "statement") {
    // 与标量回退同一口径：未显式提交的序列回落发布默认值（compute 路由的
    // cross-field 校验作用于 raw inputs，默认值合并发生在 compute 内部）。
    const parsed = Object.fromEntries(
      STATEMENT_SERIES_KEYS.map((key) => [
        key,
        parseNumericSeries(inputs[key] ?? VALUATION_MODEL_CORE_DEFAULTS[key], key, { minLength: 3, maxLength: 15 }),
      ]),
    );
    for (const key of STATEMENT_SERIES_KEYS) {
      const series = parsed[key] as { ok: boolean; error?: string };
      if (!series.ok) {
        errors.push({ key, code: "INPUT_INVALID", message: `${key}: ${series.error}` });
      }
    }
    const allOk = STATEMENT_SERIES_KEYS.every((key) => (parsed[key] as { ok: boolean }).ok);
    if (allOk) {
      const fcff = (parsed.statementFcff as { ok: true; values: number[] }).values;
      const ebit = (parsed.statementEbit as { ok: true; values: number[] }).values;
      const da = (parsed.statementDa as { ok: true; values: number[] }).values;
      const capex = (parsed.statementCapex as { ok: true; values: number[] }).values;
      const deltaWc = (parsed.statementDeltaWc as { ok: true; values: number[] }).values;
      if (new Set([fcff.length, ebit.length, da.length, capex.length, deltaWc.length]).size !== 1) {
        errors.push({ key: "statementFcff", code: "INPUT_INVALID", message: "statementFcff: 六个报表序列期数必须一致" });
      } else {
        const tax = num(inputs, "taxRate");
        for (let i = 0; i < fcff.length; i += 1) {
          const derived = ebit[i] * (1 - tax) + da[i] - capex[i] - deltaWc[i];
          if (Math.abs(derived - fcff[i]) > 0.05) {
            errors.push({
              key: "statementFcff",
              code: "INPUT_INVALID",
              message: `statementFcff: 第 ${i + 1} 期勾稽不一致（EBIT×(1−税率)+D&A−CapEx−ΔWC=${derived.toFixed(4)} ≠ FCFF=${fcff[i]}）`,
            });
          }
        }
      }
    }
  }
  return errors;
}

/**
 * 分层 AuditCheck（source/engine/run）+ 结构化 warnings。
 * 全部由 compute 的版本化输出与本次输入推导，不重算任何公式。
 */
export function buildCoreAudit(inputs: Inputs, result: ComputeResult): Pick<CoreComputeResult, "checks" | "structuredWarnings" | "sources"> {
  const checks: CoreAuditCheck[] = [];
  const structuredWarnings: CoreWarning[] = [];
  const mode = str(inputs, "mode");
  const wacc = num(inputs, "wacc");
  const g = num(inputs, "terminalGrowth");
  const shares = num(inputs, "shares");
  const out = result.outputs;
  const rows = result.cashflow;
  const schedules = (result as unknown as ValuationModelCoreResult).schedules;

  // ── run 层：本次输入触发的条件（失败必须 blocking，规格 §5.5）──
  checks.push({
    id: "run.wacc_gt_g",
    scope: "run",
    severity: "error",
    status: wacc > g ? "pass" : "fail",
    observed: wacc,
    expected: `> ${g}`,
    message: "WACC 必须大于永续增长率 g（Gordon 终值分母）",
    blocking: true,
  });
  checks.push({
    id: "run.shares_positive",
    scope: "run",
    severity: "error",
    status: shares > 0 ? "pass" : "fail",
    observed: shares,
    expected: "> 0",
    message: "总股本必须为正，才能输出每股价值",
    blocking: true,
  });
  checks.push({
    id: "run.input_mode",
    scope: "run",
    severity: "info",
    status: mode === "assumption" || mode === "statement" ? "pass" : "fail",
    observed: mode,
    expected: "assumption | statement",
    message:
      mode === "assumption"
        ? "假设驱动模式：由收入增速/利润率/再投资比率自建 FCFF（七表模板口径）"
        : mode === "statement"
          ? "报表模式：六个显式报表序列（FCFF/收入/EBIT/D&A/CapEx/ΔWC），勾稽一致后输出三表"
          : "输入模式必须是 assumption 或 statement",
    blocking: false,
  });

  // ── engine 层：引擎自身不变量（失败必须 blocking）──
  const bsDelta = out.balanceSheetDelta;
  checks.push({
    id: "engine.balance_sheet_delta",
    scope: "engine",
    severity: "error",
    status: Number.isFinite(bsDelta) && Math.abs(bsDelta) <= BALANCE_TOLERANCE ? "pass" : "fail",
    observed: bsDelta,
    expected: 0,
    tolerance: BALANCE_TOLERANCE,
    message: "三表配平偏差（资产侧 cash+PP&E+营运资本 与 负债权益侧 债务+权益 独立累计后相减）必须为 0",
    blocking: true,
  });
  const cbDelta = out.cashBridgeDelta;
  checks.push({
    id: "engine.cash_bridge_delta",
    scope: "engine",
    severity: "error",
    status: Number.isFinite(cbDelta) && Math.abs(cbDelta) <= BALANCE_TOLERANCE ? "pass" : "fail",
    observed: cbDelta,
    expected: 0,
    tolerance: BALANCE_TOLERANCE,
    message: "现金桥偏差（期末现金 −（期初现金 + ΣFCFF + Σ循环贷记 − Σ扫偿））必须为 0",
    blocking: true,
  });
  const openingDelta = out.openingBalanceDelta;
  checks.push({
    id: "engine.opening_balance",
    scope: "engine",
    severity: "error",
    status: Number.isFinite(openingDelta) && Math.abs(openingDelta) <= BALANCE_TOLERANCE ? "pass" : "fail",
    observed: openingDelta,
    expected: 0,
    tolerance: BALANCE_TOLERANCE,
    message: "期初资产负债表必须配平（不配平在 compute 前置校验即拒绝；此处复核观测值）",
    blocking: true,
  });
  const finiteOutputs = Object.values(out).every((v) => typeof v === "number" && Number.isFinite(v));
  const finiteRows = rows.every((row) => Number.isFinite(row.fcff) && Number.isFinite(row.discountedFcff));
  checks.push({
    id: "engine.finite_outputs",
    scope: "engine",
    severity: "error",
    status: finiteOutputs && finiteRows ? "pass" : "fail",
    observed: finiteOutputs && finiteRows ? 0 : 1,
    expected: 0,
    message: "全部输出与 FCFF/折现序列必须为有限数（两种模式均含经营科目）",
    blocking: true,
  });

  // ── run 层：预测形状（两种模式都必须给出经营科目列）──
  const expectedRows = out.forecastYears;
  const shapeOk =
    rows.length === expectedRows &&
    rows.every((row) => row.revenue !== undefined && row.ebit !== undefined && row.nopat !== undefined);
  checks.push({
    id: "run.forecast_shape",
    scope: "run",
    severity: "info",
    status: shapeOk ? "pass" : "fail",
    observed: `${rows.length} 行 × 含经营科目`,
    expected: `${expectedRows} 行（mode=${mode}）`,
    message: "预测行数必须等于预测年数，且逐行给出收入/EBIT/NOPAT 科目（两种模式）",
    blocking: false,
  });

  // ── statement 模式勾稽（0.10.0：六序列已交付，勾稽残差必须为 0）──
  if (mode === "statement") {
    const maxDev = schedules ? schedules.statementFcffMaxDeviation : Number.NaN;
    checks.push({
      id: "run.statement_fcff_consistency",
      scope: "run",
      severity: "error",
      status: Number.isFinite(maxDev) && maxDev <= 0.05 ? "pass" : "fail",
      observed: Number.isFinite(maxDev) ? round(maxDev, 6) : "non-finite",
      expected: "≤ 0.05",
      tolerance: 0.05,
      message: "statement 模式六序列勾稽：EBIT×(1−税率)+D&A−CapEx−ΔWC 与提交 FCFF 的最大偏差",
      blocking: true,
    });
  }

  // ── 终值集中度：非阻断 warning（口径与 blth-dcf 一致）──
  const terminalShare = out.terminalPctEv;
  const terminalOk = Number.isFinite(terminalShare) && terminalShare <= TERMINAL_SHARE_WARN_THRESHOLD;
  checks.push({
    id: "run.terminal_share_concentration",
    scope: "run",
    severity: "warning",
    status: terminalOk ? "pass" : "fail",
    observed: Number.isFinite(terminalShare) ? Math.round(terminalShare * 10000) / 10000 : "non-finite",
    expected: `≤ ${TERMINAL_SHARE_WARN_THRESHOLD}`,
    message: Number.isFinite(terminalShare)
      ? terminalShare > TERMINAL_SHARE_CRITICAL_THRESHOLD
        ? `终值占 EV ${(terminalShare * 100).toFixed(1)}%（>95%）：估值主要由终值驱动，对 wacc−g 高度敏感`
        : `终值占 EV ${(terminalShare * 100).toFixed(1)}%（>85%）：明确期现金流占比低，估值对 wacc−g 高度敏感`
      : "终值占比不可得（EV 非有限）",
    blocking: false,
  });
  if (!terminalOk && Number.isFinite(terminalShare)) {
    structuredWarnings.push({
      code: "TERMINAL_VALUE_CONCENTRATION",
      message:
        terminalShare > TERMINAL_SHARE_CRITICAL_THRESHOLD
          ? `终值占 EV ${(terminalShare * 100).toFixed(1)}%，超过 95% 临界阈值：估值主要由终值驱动，结论需显式解释 wacc−g 假设`
          : `终值占 EV ${(terminalShare * 100).toFixed(1)}%，超过 85% 警告阈值：估值主要由终值驱动，对 wacc−g 高度敏感`,
    });
  }

  // ── source 层：源工作簿历史事实（非阻断但必须展示）──
  checks.push({
    id: "source.workbook_balance_check_failed",
    scope: "source",
    severity: "warning",
    status: "fail",
    observed: "预测期资产负债表校验未通过",
    expected: "来源工作簿配平通过",
    message: "来源工作簿（七表模板）的预测期资产负债表校验未通过；本引擎为公式重建，此差异仅作非阻断披露，不代表已修复来源文件",
    blocking: false,
  });
  structuredWarnings.push({
    code: "SOURCE_WORKBOOK_BALANCE_CHECK",
    message: "来源警告（非阻断）：来源工作簿的预测期资产负债表校验未通过；本引擎为公式重建，不代表已修复来源文件。",
  });

  return { checks, structuredWarnings, sources: CORE_SOURCES };
}

function round(value: number, digits = 6): number {
  return Math.round((value + Number.EPSILON) * 10 ** digits) / 10 ** digits;
}

/**
 * 把审计层 additive 附加到模型定义的 compute 之上（数值与版本化日程逐位不变）。
 * 供 lib/engine/registry.ts 在发布闭包之外组装。
 */
export function attachCoreAudit(def: ModelDefinition): ModelDefinition {
  return {
    ...def,
    // 本地安全适配：CoreComputeResult（可空 sensitivity / schedules）对共享
    // ModelDefinition.compute 面做恒等收窄（运行时值不变）。
    compute: ((inputs: Inputs): CoreComputeResult => {
      const result = def.compute(inputs) as unknown as ValuationModelCoreResult;
      const audit = buildCoreAudit(inputs, result as unknown as ComputeResult);
      return {
        ...result,
        ...audit,
        schedules: result.schedules,
        sensitivityGrid: result.sensitivity[0],
      };
    }) as unknown as ModelDefinition["compute"],
  };
}

// 重导出（UI/测试契约面）：0.10.0 版本化日程与 0.9.0 冻结重放入口。
export type { CoreSchedulesV2, CoreSensitivityGrid, ValuationModelCoreResult } from "./compute";
export { toCore090Result, computeValuationModelCore090 } from "./frozen-0.9.0";
export { computeValuationModelCore } from "./compute";
