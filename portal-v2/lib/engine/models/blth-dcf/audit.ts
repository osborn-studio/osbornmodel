import type { ComputeResult, Inputs, SensitivityGrid } from "../../types";
import { BLTH_DEFAULTS } from "./defaults";

/**
 * WP-28：blth-dcf 审计层（规格 §9.3/§9.4，ADR-VS-004）。
 *
 * 只读校验与证据组装，不含任何估值公式：数值全部取自 compute.ts 的 BLTHCore
 * 输出，本模块不得重算收入/DCF，保证黄金输出零漂移。
 *
 * 结构化 AuditCheck / Warning 与 lib/playground/types.ts 的同名契约结构兼容
 * （playground adapter 直接按结构接纳）；为保持 engine 闭包不反向依赖 UI 层，
 * 这里以本地等价接口声明。
 */

export interface BlthAuditCheck {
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

export interface BlthWarning {
  code: string;
  message: string;
}

export interface BlthIndicationContribution {
  id: string;
  label: string;
  region: "CN" | "US";
  /** 适应症在预测窗内的收入峰值（¥亿）。 */
  peakRevenue: number;
  /** 峰值所在年份。 */
  peakYear: number;
  /** 2034（末年）收入（¥亿）。 */
  finalYearRevenue: number;
  /** 占末年创新药收入合计的比例（0-1）。 */
  shareOfFinalYearInnovativeRevenue: number;
}

export interface BlthSourceLimitation {
  id: string;
  title: string;
  locator: string;
  accessScope: "private-release";
  note: string;
}

/** 引擎结果附加审计元数据（对 ComputeResult 做 additive 扩展，数值不变）。 */
export interface BlthComputeResult extends ComputeResult {
  checks: BlthAuditCheck[];
  structuredWarnings: BlthWarning[];
  contributions: BlthIndicationContribution[];
  sources: BlthSourceLimitation[];
}

/** 五适应症与暴露输入 key（与 compute.ts INDICATIONS 对齐，仅用于校验映射）。 */
const CEILING_KEYS = [
  "cn_nsclc_ceiling",
  "cn_breast_ceiling",
  "cn_npc_ceiling",
  "us_nsclc_ceiling",
  "us_breast_ceiling",
] as const;

const PRICE_KEYS = [
  "cn_nsclc_launchPrice",
  "cn_breast_launchPrice",
  "cn_npc_launchPrice",
  "us_nsclc_launchPrice",
  "us_breast_launchPrice",
] as const;

const RATE_KEYS = ["gross_margin", "sga_pct", "mgmt_pct", "rd_pct", "tax_rate"] as const;

function num(inputs: Inputs, key: string): number {
  const v = inputs[key] ?? BLTH_DEFAULTS[key];
  return typeof v === "string" ? parseFloat(v) : (v as number);
}

/**
 * 结构化跨字段违规：`code` 是 WP-01 错误码目录中的稳定错误码
 * （tests/playground/error-codes.test.ts 保证唯一），便于 compute / durable-run
 * 两个边界返回同一 typed error，而不是一律折叠为 INPUT_INVALID。
 */
export interface BlthCrossFieldViolation {
  key: string;
  code: "WACC_NOT_GREATER_THAN_G" | "SHARES_NOT_POSITIVE" | "INPUT_INVALID";
  message: string;
}

/**
 * 跨字段校验（规格 §9.3）。单字段 min/max 由 definition.ts 的 InputField 声明、
 * lib/engine/validate.ts 强制；此处只做需要跨输入关系的规则。
 * 返回空数组 = 通过；否则返回结构化违规列表（run service 以 422 拒绝并透传 code）。
 */
export function crossValidateBlthInputs(inputs: Inputs): BlthCrossFieldViolation[] {
  const errors: BlthCrossFieldViolation[] = [];
  const wacc = num(inputs, "wacc");
  const g = num(inputs, "g");
  const shares = num(inputs, "shares");
  const exchange = num(inputs, "exchange");

  if (!Number.isFinite(wacc) || !Number.isFinite(g) || wacc <= g) {
    errors.push({
      key: "wacc",
      code: "WACC_NOT_GREATER_THAN_G",
      message: `wacc: WACC 必须大于永续增长率 g（wacc=${wacc}, g=${g}）`,
    });
  }
  if (!Number.isFinite(shares) || shares <= 0) {
    errors.push({
      key: "shares",
      code: "SHARES_NOT_POSITIVE",
      message: `shares: 总股本必须为正数（shares=${shares}）`,
    });
  }
  if (!Number.isFinite(exchange) || exchange <= 0) {
    errors.push({ key: "exchange", code: "INPUT_INVALID", message: `exchange: USD→CNY 汇率必须为正数（exchange=${exchange}）` });
  }
  for (const key of CEILING_KEYS) {
    const v = num(inputs, key);
    // 峰值市占率 / 风险调整概率域：[0,1]
    if (!Number.isFinite(v) || v < 0 || v > 1) {
      errors.push({ key, code: "INPUT_INVALID", message: `${key}: 市占率/概率必须在 [0,1]（当前 ${v}）` });
    }
  }
  for (const key of PRICE_KEYS) {
    const v = num(inputs, key);
    if (!Number.isFinite(v) || v <= 0) {
      errors.push({ key, code: "INPUT_INVALID", message: `${key}: 年治疗费必须为正数（当前 ${v}）` });
    }
  }
  for (const key of RATE_KEYS) {
    const v = num(inputs, key);
    if (!Number.isFinite(v) || v < 0 || v >= 1) {
      errors.push({ key, code: "INPUT_INVALID", message: `${key}: 比率必须在 [0,1)（当前 ${v}）` });
    }
  }
  const genericsBase = num(inputs, "generics_base");
  if (!Number.isFinite(genericsBase) || genericsBase < 0) {
    errors.push({ key: "generics_base", code: "INPUT_INVALID", message: `generics_base: 仿制药起始收入不得为负（当前 ${genericsBase}）` });
  }
  return errors;
}

/** 终值占比告警阈值（规格 §9.3：>85% 警告；>95% 仍可运行但 G3 默认不通过）。 */
export const TERMINAL_SHARE_WARN_THRESHOLD = 0.85;
export const TERMINAL_SHARE_CRITICAL_THRESHOLD = 0.95;

export const BLTH_SOURCE_ID = "blth-v6.38-xlsx";

/** §J 黄金锚点（默认基线 lineage 的精确回归值，非投资结论）。 */
export const BLTH_GOLDEN_PER_SHARE = 57.21155321538471;
export const BLTH_GOLDEN_EV = 229.56371477953886;
export const BLTH_GOLDEN_TERMINAL_SHARE = 0.937123712057671;
/** 源 Excel 提取容差（黄金 fixture 的声明容差，±5%）。 */
export const BLTH_GOLDEN_TOLERANCE = 0.05;

export const BLTH_SOURCES: BlthSourceLimitation[] = [
  {
    id: BLTH_SOURCE_ID,
    title: "百利天恒 综合估值模型 v6.38（Excel）",
    locator: "私有不可变源附件（5 适应症黄金收入流 §J）",
    accessScope: "private-release",
    note: "源工作簿不进入浏览器 bundle；黄金锚点（每股≈57.21、EV≈229.56、终值占比≈94%）为回归基线，非投资结论。",
  },
];

/** compute.ts 输出的核心结构的最小面（避免 audit → compute 反向 import）。 */
interface CoreLike {
  years: number[];
  perIndic: Record<string, number[]>;
  totalRev: number[];
  fcf: number[];
  df: number[];
  pvFcf: number;
  pvTv: number;
  ev: number;
  equity: number;
  perShare: number;
}

interface IndicLike {
  id: string;
  label: string;
  region: "CN" | "US";
}

function finiteList(values: number[]): boolean {
  return values.every((v) => Number.isFinite(v));
}

/**
 * 分层 AuditCheck（source/engine/run）+ 五适应症贡献 + 结构化 warnings。
 * 全部由 core 输出推导，不重算任何公式。
 *
 * `overrides` 是调用方显式提交的输入（未含默认填充）；用于判断本 run 是否
 * 仍在默认基线 lineage 上——黄金 source 锚点只对默认 lineage 有意义，
 * scenario 覆盖下为 not-run 而不是硬编码 pass（复审修复）。
 */
export function buildBlthAudit(
  inputs: Inputs,
  core: CoreLike,
  indications: IndicLike[],
  sensitivity: SensitivityGrid[],
  overrides: Inputs = {},
): Pick<BlthComputeResult, "checks" | "structuredWarnings" | "contributions" | "sources"> {
  const checks: BlthAuditCheck[] = [];
  const structuredWarnings: BlthWarning[] = [];
  const wacc = num(inputs, "wacc");
  const g = num(inputs, "g");
  const shares = num(inputs, "shares");
  const last = core.years.length - 1;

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

  // ── engine 层：新实现自身不变量（失败必须 blocking）──
  const finalSum = indications.reduce((acc, p) => acc + core.perIndic[p.id][last], 0);
  const additivityDelta = Math.abs(finalSum - core.totalRev[last]);
  checks.push({
    id: "engine.revenue_additivity",
    scope: "engine",
    severity: "error",
    status: additivityDelta <= 1e-9 ? "pass" : "fail",
    observed: additivityDelta,
    expected: 0,
    tolerance: 1e-9,
    message: "末年创新药收入合计 = 五适应症收入之和",
    blocking: true,
  });
  const streamsFinite =
    finiteList(core.fcf) && finiteList(core.df) && finiteList(core.totalRev) &&
    Number.isFinite(core.ev) && Number.isFinite(core.equity) && Number.isFinite(core.perShare);
  checks.push({
    id: "engine.finite_streams",
    scope: "engine",
    severity: "error",
    status: streamsFinite ? "pass" : "fail",
    observed: streamsFinite ? 0 : 1,
    expected: 0,
    message: "收入流、FCF、折现因子与估值输出必须全部为有限数",
    blocking: true,
  });
  const grid = sensitivity[0];
  const shapeOk =
    grid !== undefined && grid.rows.length === 5 && grid.cols.length === 5 &&
    grid.values.length === 5 && grid.values.every((row) => row.length === 5);
  checks.push({
    id: "run.sensitivity_shape",
    scope: "run",
    severity: "info",
    status: shapeOk ? "pass" : "fail",
    observed: grid ? `${grid.values.length}×${grid.values[0]?.length ?? 0}` : "0×0",
    expected: "5×5",
    message: "WACC × g 敏感性矩阵必须为 5×5",
    blocking: false,
  });

  // ── 终值集中度：非阻断 warning（规格 §9.3：>85% 警告；>95% 仍可运行但默认不通过 G3）──
  const terminalShare = core.ev > 0 ? core.pvTv / core.ev : Number.NaN;
  const terminalOk = Number.isFinite(terminalShare) && terminalShare <= TERMINAL_SHARE_WARN_THRESHOLD;
  checks.push({
    id: "run.terminal_share_concentration",
    scope: "run",
    severity: "warning",
    status: terminalOk ? "pass" : "fail",
    observed: Number.isFinite(terminalShare) ? Math.round(terminalShare * 10000) / 10000 : "non-finite",
    expected: `≤ ${TERMINAL_SHARE_WARN_THRESHOLD}`,
    message:
      terminalShare > TERMINAL_SHARE_CRITICAL_THRESHOLD
        ? `终值占 EV ${(terminalShare * 100).toFixed(1)}%（>95%）：结果可审计，但 G3 默认不通过，需显式解释或 override`
        : `终值占 EV ${(terminalShare * 100).toFixed(1)}%（>85%）：明确期现金流占比低，估值对 wacc−g 高度敏感`,
    blocking: false,
  });
  if (!terminalOk && Number.isFinite(terminalShare)) {
    structuredWarnings.push({
      code: "TERMINAL_VALUE_CONCENTRATION",
      message:
        terminalShare > TERMINAL_SHARE_CRITICAL_THRESHOLD
          ? `终值占 EV ${(terminalShare * 100).toFixed(1)}%，超过 95% 临界阈值：结果可审计，但 G3 默认不通过，需显式解释或 override`
          : `终值占 EV ${(terminalShare * 100).toFixed(1)}%，超过 85% 警告阈值：估值主要由终值驱动，对 wacc−g 高度敏感`,
    });
  }

  // ── source 层：源附件历史事实（黄金锚点来源；非阻断但必须展示）──
  // 默认 lineage 才适用黄金锚点：pass 仅当“默认输入 + 数值命中锚点（±5%）”；
  // 默认 lineage 但数值偏离 → fail（透明 observed/expected）；scenario 覆盖 → not-run。
  const defaultLineage = Object.keys(overrides).every(
    (key) => key in BLTH_DEFAULTS && num(overrides, key) === num({}, key),
  );
  const anchorObserved = `${core.perShare.toFixed(8)} ¥/股 · EV ${core.ev.toFixed(8)} ¥亿`;
  const anchorExpected = `每股 ${BLTH_GOLDEN_PER_SHARE} · EV ${BLTH_GOLDEN_EV}（§J，±${BLTH_GOLDEN_TOLERANCE * 100}%，默认基线 lineage）`;
  const withinAnchor =
    Math.abs(core.perShare - BLTH_GOLDEN_PER_SHARE) / BLTH_GOLDEN_PER_SHARE <= BLTH_GOLDEN_TOLERANCE &&
    Math.abs(core.ev - BLTH_GOLDEN_EV) / BLTH_GOLDEN_EV <= BLTH_GOLDEN_TOLERANCE;
  checks.push({
    id: "source.blth_excel_baseline",
    scope: "source",
    severity: defaultLineage && !withinAnchor ? "warning" : "info",
    status: !defaultLineage ? "not-run" : withinAnchor ? "pass" : "fail",
    observed: anchorObserved,
    expected: anchorExpected,
    message: !defaultLineage
      ? "非默认输入 lineage（存在 scenario 覆盖）：黄金锚点仅校验默认基线，本 check 不适用（not-run）"
      : withinAnchor
        ? "黄金锚点来自《百利天恒_综合估值模型_v6.38.xlsx》内嵌校验值（Excel 收入流 ±5% 容差）"
        : "默认基线 lineage 下数值偏离黄金锚点（>±5%）：源对照失败，必须披露而非硬编码通过",
    blocking: false,
  });

  // ── 五适应症贡献证据（规格 §9.3：解释总收入的必要输出）──
  const totalFinal = core.totalRev[last];
  const contributions: BlthIndicationContribution[] = indications.map((p) => {
    const stream = core.perIndic[p.id];
    let peakIdx = 0;
    for (let t = 1; t < stream.length; t++) if (stream[t] > stream[peakIdx]) peakIdx = t;
    return {
      id: p.id,
      label: p.label,
      region: p.region,
      peakRevenue: stream[peakIdx],
      peakYear: core.years[peakIdx],
      finalYearRevenue: stream[last],
      shareOfFinalYearInnovativeRevenue: totalFinal > 0 ? stream[last] / totalFinal : 0,
    };
  });

  return { checks, structuredWarnings, contributions, sources: BLTH_SOURCES };
}
