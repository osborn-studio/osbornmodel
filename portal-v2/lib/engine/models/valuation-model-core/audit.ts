import type { ComputeResult, Inputs, ModelDefinition } from "../../types";
import { parseFcffSeries } from "./validation";
import { VALUATION_MODEL_CORE_DEFAULTS } from "./compute";

/**
 * WP-23：valuation-model-core 审计层（规格 §5.5/§5.6，ADR-VS-004）。
 *
 * 只读校验与证据组装，不含任何估值公式：数值全部取自冻结的 compute.ts 输出
 * （0.9.0 release，engineArtifactDigest 不变），本模块不得重算收入/折现/终值，
 * 保证 characterization 数值零漂移。
 *
 * 与 blth-dcf/audit.ts（随 blth artifact 摘要发布）不同：core 0.9.0 已按冻结
 * 文件闭包（definition/compute/validation/index）发布，本文件不进入该闭包——
 * 它对 request→数值输出的映射零影响（只 additive 追加展示/审计字段，见
 * attachCoreAudit），因此 0.9.0 的 digest 与 replay 语义保持不变。此边界与
 * lib/engine/cross-field.ts（同为闭包外的 additive 校验分发）一致。
 *
 * 结构化 AuditCheck / Warning 与 lib/playground/types.ts 的同名契约结构兼容
 * （playground adapter 直接按结构接纳）；为保持 engine 闭包不反向依赖 UI 层，
 * 这里以本地等价接口声明。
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

/** 引擎结果附加审计元数据（对 ComputeResult 做 additive 扩展，数值不变）。 */
export interface CoreComputeResult extends ComputeResult {
  checks: CoreAuditCheck[];
  structuredWarnings: CoreWarning[];
  sources: CoreSourceLimitation[];
  /** WP-23 复审修复：三表/DCF 展示日程（全部由引擎输出加总/引用，零公式重算）。 */
  schedules: CoreSchedules;
  /** WP-23 复审修复：WACC × 永续增长敏感性矩阵（每格 = 冻结引擎重执行结果）。 */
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

/** 配平类校验容差（compute 输出按 1e-9 舍入，构造性配平残差为 0）。 */
const BALANCE_TOLERANCE = 1e-6;

// 未提供的输入回落到 0.9.0 发布默认值（与 compute.ts 的 {...DEFAULTS, ...raw} 同一口径；
// 非持久化 compute 路由只传显式提交的输入，blth-dcf/audit.ts 同样回落 BLTH_DEFAULTS）。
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
    const series = parseFcffSeries(inputs.statementFcff);
    if (!series.ok) {
      errors.push({ key: "statementFcff", code: "INPUT_INVALID", message: `statementFcff: ${series.error}` });
    }
  }
  return errors;
}

/**
 * 分层 AuditCheck（source/engine/run）+ 结构化 warnings。
 * 全部由冻结 compute 的输出与本次输入推导，不重算任何公式。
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
          ? "报表模式：预测期 FCFF 序列直接折现，经营科目不可得"
          : "输入模式必须是 assumption 或 statement",
    blocking: false,
  });

  // ── engine 层：冻结引擎自身不变量（失败必须 blocking）──
  const bsDelta = out.balanceSheetDelta;
  checks.push({
    id: "engine.balance_sheet_delta",
    scope: "engine",
    severity: "error",
    status: Number.isFinite(bsDelta) && Math.abs(bsDelta) <= BALANCE_TOLERANCE ? "pass" : "fail",
    observed: bsDelta,
    expected: 0,
    tolerance: BALANCE_TOLERANCE,
    message: "三表配平偏差（资产−负债−权益）必须为 0（构造性配平）",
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
    message: "现金桥偏差（期初现金 + ΣFCFF = 期末现金）必须为 0",
    blocking: true,
  });
  const finiteOutputs = Object.values(out).every((v) => typeof v === "number" && Number.isFinite(v));
  const statementScoped = mode === "statement";
  const finiteRows = rows.every((row) => Number.isFinite(row.fcff) && Number.isFinite(row.discountedFcff));
  checks.push({
    id: "engine.finite_outputs",
    scope: "engine",
    severity: "error",
    status: finiteOutputs && finiteRows ? "pass" : "fail",
    observed: finiteOutputs && finiteRows ? 0 : 1,
    expected: 0,
    message: statementScoped
      ? "全部输出与 FCFF/折现序列必须为有限数（statement 模式仅覆盖 FCFF 汇总口径）"
      : "全部输出与 FCFF/折现序列必须为有限数",
    blocking: true,
  });

  // ── run 层：预测形状（assumption 模式必须给出经营科目列）──
  const expectedRows = out.forecastYears;
  const shapeOk =
    rows.length === expectedRows &&
    (statementScoped || rows.every((row) => row.revenue !== undefined && row.ebit !== undefined && row.nopat !== undefined));
  checks.push({
    id: "run.forecast_shape",
    scope: "run",
    severity: "info",
    status: shapeOk ? "pass" : "fail",
    observed: `${rows.length} 行 × ${statementScoped ? "FCFF 口径" : "含经营科目"}`,
    expected: `${expectedRows} 行（mode=${mode}）`,
    message: statementScoped
      ? "预测行数必须等于预测年数（statement 模式不含经营科目列）"
      : "预测行数必须等于预测年数，且假设模式逐行给出收入/EBIT/NOPAT 科目",
    blocking: false,
  });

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

  // ── statement 模式口径限制（非阻断，必须披露）──
  if (statementScoped) {
    checks.push({
      id: "run.statement_scope_limited",
      scope: "run",
      severity: "warning",
      status: "fail",
      observed: "FCFF 序列直输",
      expected: "经营科目（收入/EBIT/再投资）不可得",
      message: "statement 模式下三表与现金桥校验仅覆盖 FCFF 汇总口径，无法复核经营科目勾稽",
      blocking: false,
    });
    structuredWarnings.push({
      code: "STATEMENT_MODE_SCOPE_LIMITED",
      message: "statement 模式下经营科目不可得，三表与现金桥校验仅覆盖 FCFF 汇总口径。",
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

/**
 * 把审计层 additive 附加到冻结模型定义的 compute 之上（数值逐位不变）。
 * 供 lib/engine/registry.ts 在发布闭包之外组装；不修改 0.9.0 冻结文件，
 * 因此 engineArtifactDigest 与 replay 语义保持不变。
 */
export function attachCoreAudit(def: ModelDefinition): ModelDefinition {
  return {
    ...def,
    compute: (inputs: Inputs): CoreComputeResult => {
      const result = def.compute(inputs);
      const audit = buildCoreAudit(inputs, result);
      return {
        ...result,
        ...audit,
        schedules: buildCoreSchedules(inputs, result),
        sensitivityGrid: buildCoreSensitivity(def.compute, inputs),
      };
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// WP-23 复审修复：三表 / DCF / 敏感性展示日程（仍在 0.9.0 发布闭包之外）。
//
// 口径约束（与模块头一致）：
//  - schedules 只做引擎输出值的引用与加总（累计 FCFF 为逐行 fcff 求和），
//    不重算收入/折现/终值；资产负债表为引擎的构造性轧差口径，必须按
//    「派生日程」标注，不得冒充完整三表。
//  - sensitivityGrid 的每个格点都是对冻结引擎 def.compute 的完整重执行
//    （同一实现，非公式复制）；WACC ≤ g 的格点为 null（Gordon 分母非正，
//    无有效值——不编造数字）。
// ─────────────────────────────────────────────────────────────────────────────

/** 预测损益表行（数值取自引擎 cashflow 行；statement 模式经营科目不可得）。 */
export interface CoreIncomeRow {
  year: string;
  revenue?: number;
  ebit?: number;
  nopat?: number;
  da?: number;
  capex?: number;
  deltaWc?: number;
}

/**
 * 构造性资产负债表行（派生日程）：资产 = 净债务（负债侧 plug）+ 累计 FCFF
 * （权益侧轧差）。引擎不含债务/权益明细表，残差按定义为 0（引擎输出
 * balanceSheetDelta）；不得解读为完整预测资产负债表。
 */
export interface CoreBalanceRow {
  year: string;
  netDebt: number;
  cumulativeFcff: number;
  assets: number;
  liabilitiesAndEquity: number;
  delta: number;
}

/** DCF 输出明细（全部为引擎 outputs 的逐字引用，零换算）。 */
export interface CoreDcfDetail {
  pvExplicitFcff: number;
  pvTerminal: number;
  terminalPctEv: number;
  enterpriseValue: number;
  equityValue: number;
  perShare: number;
  wacc: number;
  terminalGrowth: number;
  forecastYears: number;
  discountConvention: "mid-year";
  terminalMethod: "gordon";
}

export interface CoreSchedules {
  income: CoreIncomeRow[];
  balance: CoreBalanceRow[];
  dcf: CoreDcfDetail;
  /** schedule 口径限制（statement 模式经营科目不可得等），UI 必须披露。 */
  limitations: string[];
}

export interface CoreSensitivityGrid {
  rowLabel: string;
  colLabel: string;
  /** 行 = WACC，列 = 永续增长 g（小数，非百分数）。 */
  rows: number[];
  cols: number[];
  /** 每股价值（¥/股）；WACC ≤ g 的格点为 null（无有效解）。 */
  values: (number | null)[][];
  valueLabel: string;
  /** 基准格（本次运行提交的 wacc/g）在矩阵中的位置。 */
  baseRowIndex: number;
  baseColIndex: number;
}

const SENSITIVITY_WACC_OFFSETS = [-0.04, -0.02, 0, 0.02, 0.04];
const SENSITIVITY_G_OFFSETS = [-0.02, -0.01, 0, 0.01, 0.02];

export function buildCoreSchedules(inputs: Inputs, result: ComputeResult): CoreSchedules {
  const out = result.outputs;
  const netDebt = num(inputs, "netDebt");
  const mode = str(inputs, "mode");
  const income: CoreIncomeRow[] = result.cashflow.map((row) => ({
    year: row.label ?? row.date,
    ...(mode === "assumption"
      ? {
          revenue: row.revenue as number | undefined,
          ebit: row.ebit as number | undefined,
          nopat: row.nopat as number | undefined,
          da: row.da as number | undefined,
          capex: row.capex as number | undefined,
          deltaWc: row.deltaWc as number | undefined,
        }
      : {}),
  }));
  let cumulative = 0;
  const balance: CoreBalanceRow[] = result.cashflow.map((row) => {
    cumulative += typeof row.fcff === "number" ? row.fcff : 0;
    const rounded = (v: number) => Math.round((v + Number.EPSILON) * 1e6) / 1e6;
    const assets = rounded(netDebt + cumulative);
    return {
      year: row.label ?? row.date,
      netDebt,
      cumulativeFcff: rounded(cumulative),
      assets,
      liabilitiesAndEquity: assets,
      delta: out.balanceSheetDelta,
    };
  });
  const dcf: CoreDcfDetail = {
    pvExplicitFcff: out.pvExplicitFcff,
    pvTerminal: out.pvTerminal,
    terminalPctEv: out.terminalPctEv,
    enterpriseValue: out.enterpriseValue,
    equityValue: out.equityValue,
    perShare: out.perShare,
    wacc: out.wacc,
    terminalGrowth: out.terminalGrowth,
    forecastYears: out.forecastYears,
    discountConvention: "mid-year",
    terminalMethod: "gordon",
  };
  const limitations = [
    "资产负债表为构造性轧差口径（净债务 plug + 累计 FCFF 权益侧轧差），引擎不含债务/权益明细表，不得解读为完整预测资产负债表。",
    "来源工作簿的预测期资产负债表校验未通过（非阻断披露）。",
  ];
  if (mode === "statement") {
    limitations.push("statement 模式下经营科目（收入/EBIT/再投资）不可得，预测损益表不展示，口径限制必须披露。");
  }
  return { income, balance, dcf, limitations };
}

export function buildCoreSensitivity(
  compute: (inputs: Inputs) => ComputeResult,
  rawInputs: Inputs,
): CoreSensitivityGrid {
  const effective: Inputs = { ...VALUATION_MODEL_CORE_DEFAULTS, ...rawInputs };
  const baseWacc = num(effective, "wacc");
  const baseG = num(effective, "terminalGrowth");
  const rows = SENSITIVITY_WACC_OFFSETS.map((d) => Math.round((baseWacc + d) * 1e6) / 1e6);
  const cols = SENSITIVITY_G_OFFSETS.map((d) => Math.round((baseG + d) * 1e6) / 1e6);
  const values = rows.map((wacc) =>
    cols.map((g) => {
      if (!(wacc > g)) return null; // Gordon 分母非正：无有效值，不编造。
      return compute({ ...effective, wacc, terminalGrowth: g }).outputs.perShare;
    }),
  );
  return {
    rowLabel: "WACC",
    colLabel: "永续增长 g",
    rows,
    cols,
    values,
    valueLabel: "每股价值（¥/股）",
    baseRowIndex: SENSITIVITY_WACC_OFFSETS.indexOf(0),
    baseColIndex: SENSITIVITY_G_OFFSETS.indexOf(0),
  };
}
