import type { ComputeResult, Inputs } from "../../types";

/**
 * valuation-model-core@0.9.0 冻结重放模块（WP-23 第二轮修复）。
 *
 * 0.10.0 起活代码（compute.ts / audit.ts）实现真正的三表 roll-forward，其结果
 * 形状与数值均不同于 0.9.0。为保证旧 durable run 的重放逐位一致，本文件把
 * 0.9.0 的 compute 管线与审计层管线做**自包含快照**（发布时的字节快照，不经
 * 由活模块），`toCore090Result(inputs)` 直接产出 0.9.0 发布时的完整审计结果
 * （含 checks / structuredWarnings / sources / schedules / sensitivityGrid
 * additive 字段），与存储的 outputHash 逐位可比。
 *
 * 冻结语义（ADR-002 fail-closed 之外的形状等价路径）：本文件一经登记绝不修改；
 * 其正确性由 tests/valuation-model-core.release.test.ts 的黄金哈希钉住
 * （6939a272… / 0c568e53…，发布前实测）。文件属于 0.10.0 的 engine artifact
 * 摘要闭包（tests/support/engineDigest.ts）。
 */

// ── 0.9.0 默认向量（快照） ──────────────────────────────────────────────────

export const VALUATION_MODEL_CORE_DEFAULTS_090: Inputs = {
  mode: "assumption",
  wacc: 0.1,
  terminalGrowth: 0.025,
  netDebt: 100,
  shares: 100,
  baseYear: 2026,
  openingCash: 100,
  baseRevenue: 1000,
  forecastYears: 5,
  revenueGrowth: 0.08,
  grossMargin: 0.45,
  opexRatio: 0.25,
  taxRate: 0.2,
  daRatio: 0.04,
  capexRatio: 0.05,
  wcRatio: 0.02,
  statementFcff: "120; 180; 240; 300; 360",
};

// ── 0.9.0 校验（快照） ──────────────────────────────────────────────────────

export function parseFcffSeries090(raw: unknown): { ok: true; values: number[] } | { ok: false; error: string } {
  if (typeof raw !== "string" || raw.trim() === "") {
    return { ok: false, error: "statementFcff 必须是以逗号或分号分隔的 FCFF 数值序列" };
  }
  const parts = raw.split(/[,;，；]/).map((s) => s.trim()).filter((s) => s.length > 0);
  if (parts.length < 3 || parts.length > 15) {
    return { ok: false, error: "FCFF 序列长度必须在 3–15 期" };
  }
  const values: number[] = [];
  for (const part of parts) {
    const value = Number(part);
    if (!Number.isFinite(value)) {
      return { ok: false, error: `FCFF 序列包含非有限数值：${part}` };
    }
    values.push(value);
  }
  return { ok: true, values };
}

export function validateValuationModelCore090(inputs: Inputs): string[] {
  const errors: string[] = [];
  const num = (key: string): number | undefined => {
    const value = Number(inputs[key]);
    if (!Number.isFinite(value)) {
      errors.push(`${key} 必须是有限数值`);
      return undefined;
    }
    return value;
  };

  const mode = inputs.mode ?? "assumption";
  if (mode !== "assumption" && mode !== "statement") {
    errors.push("mode 必须是 assumption 或 statement");
  }

  const wacc = num("wacc");
  const g = num("terminalGrowth");
  const shares = num("shares");
  num("netDebt");
  num("openingCash");
  const baseYear = num("baseYear");

  if (wacc !== undefined && g !== undefined && !(wacc > g)) {
    errors.push("WACC 必须大于永续增长率 g");
  }
  if (wacc !== undefined && (wacc <= 0 || wacc > 0.5)) {
    errors.push("WACC 必须位于 (0, 50%]");
  }
  if (g !== undefined && (g < -0.1 || g > 0.1)) {
    errors.push("永续增长率必须位于 [-10%, 10%]");
  }
  if (shares !== undefined && shares <= 0) {
    errors.push("总股本必须为正数");
  }
  if (baseYear !== undefined && !Number.isInteger(baseYear)) {
    errors.push("预测起始年必须是整数");
  }

  if (mode === "assumption") {
    const years = num("forecastYears");
    if (years !== undefined && (years < 3 || years > 15 || !Number.isInteger(years))) {
      errors.push("预测年数必须是 3–15 的整数");
    }
    num("baseRevenue");
    num("revenueGrowth");
    num("grossMargin");
    num("opexRatio");
    num("taxRate");
    num("daRatio");
    num("capexRatio");
    num("wcRatio");
  } else if (mode === "statement") {
    const series = parseFcffSeries090(inputs.statementFcff);
    if (!series.ok) errors.push(series.error);
  }

  return errors;
}

// ── 0.9.0 compute（快照） ───────────────────────────────────────────────────

const sum090 = (values: number[]) => values.reduce((a, b) => a + b, 0);
const pvSeries090 = (values: number[], wacc: number) => values.map((value, i) => value / Math.pow(1 + wacc, i + 0.5));
const terminalValue090 = (fcff: number, wacc: number, g: number) => (fcff * (1 + g)) / (wacc - g);
const round090 = (value: number, digits = 6) => Math.round((value + Number.EPSILON) * 10 ** digits) / 10 ** digits;

interface ForecastRow090 {
  year: number;
  revenue: number;
  ebit: number;
  nopat: number;
  da: number;
  capex: number;
  deltaWc: number;
  fcff: number;
}

function buildAssumptionRows090(inputs: Inputs, years: number, baseYear: number): ForecastRow090[] {
  const rows: ForecastRow090[] = [];
  let previousRevenue = Number(inputs.baseRevenue);
  for (let i = 0; i < years; i += 1) {
    const revenue = previousRevenue * (1 + Number(inputs.revenueGrowth));
    const ebit = revenue * (Number(inputs.grossMargin) - Number(inputs.opexRatio));
    const nopat = ebit * (1 - Number(inputs.taxRate));
    const da = revenue * Number(inputs.daRatio);
    const capex = revenue * Number(inputs.capexRatio);
    const deltaWc = Math.max(0, revenue - previousRevenue) * Number(inputs.wcRatio);
    const fcff = nopat + da - capex - deltaWc;
    rows.push({ year: baseYear + i, revenue, ebit, nopat, da, capex, deltaWc, fcff });
    previousRevenue = revenue;
  }
  return rows;
}

function buildStatementRows090(values: number[], baseYear: number): ForecastRow090[] {
  return values.map((fcff, i) => ({
    year: baseYear + i,
    revenue: Number.NaN,
    ebit: Number.NaN,
    nopat: Number.NaN,
    da: Number.NaN,
    capex: Number.NaN,
    deltaWc: Number.NaN,
    fcff,
  }));
}

function balanceSheetDelta090(rows: ForecastRow090[], netDebt: number): number {
  const cumulativeFcff = sum090(rows.map((row) => row.fcff));
  const assets = netDebt + cumulativeFcff;
  const liabilitiesPlusEquity = netDebt + cumulativeFcff;
  return assets - liabilitiesPlusEquity;
}

function cashBridgeDelta090(rows: ForecastRow090[], openingCash: number, pvTerminal: number): number {
  const endingCash = openingCash + sum090(rows.map((row) => row.fcff));
  const bridge = openingCash + sum090(rows.map((row) => row.fcff)) + pvTerminal - endingCash;
  return bridge - pvTerminal;
}

export function computeValuationModelCore090(raw: Inputs): ComputeResult {
  const inputs = { ...VALUATION_MODEL_CORE_DEFAULTS_090, ...raw };
  const errors = validateValuationModelCore090(inputs);
  if (errors.length > 0) throw new Error(errors.join("；"));

  const mode = (inputs.mode as string) ?? "assumption";
  const wacc = Number(inputs.wacc);
  const g = Number(inputs.terminalGrowth);
  const shares = Number(inputs.shares);
  const netDebt = Number(inputs.netDebt);
  const openingCash = Number(inputs.openingCash);
  const baseYear = Math.trunc(Number(inputs.baseYear));

  let rows: ForecastRow090[];
  if (mode === "statement") {
    const series = parseFcffSeries090(inputs.statementFcff);
    if (!series.ok) throw new Error(series.error);
    rows = buildStatementRows090(series.values, baseYear);
  } else {
    const years = Math.trunc(Number(inputs.forecastYears));
    rows = buildAssumptionRows090(inputs, years, baseYear);
  }

  const fcffSeries = rows.map((row) => row.fcff);
  const years = rows.length;
  const discounted = pvSeries090(fcffSeries, wacc);
  const tv = terminalValue090(fcffSeries[years - 1], wacc, g);
  const pvTerminal = tv / Math.pow(1 + wacc, years);
  const ev = sum090(discounted) + pvTerminal;
  const equity = ev - netDebt;

  const bsDelta = round090(balanceSheetDelta090(rows, netDebt), 9);
  const cbDelta = round090(cashBridgeDelta090(rows, openingCash, pvTerminal), 9);
  const warnings: string[] = [
    "来源警告（非阻断）：来源工作簿的预测期资产负债表校验未通过；本引擎为公式重建，不代表已修复来源文件。",
  ];
  if (Math.abs(bsDelta) > 1e-6) warnings.push(`三表配平偏差 ${bsDelta} 超出容差，请检查行间公式。`);
  if (Math.abs(cbDelta) > 1e-6) warnings.push(`现金桥偏差 ${cbDelta} 超出容差，请检查期初现金与 FCFF 序列。`);
  if (mode === "statement") warnings.push("statement 模式下经营科目不可得，三表与现金桥校验仅覆盖 FCFF 汇总口径。");
  warnings.push("使用前必须统一收入、净债务与股本单位（默认 ¥亿 / 亿股 / 元每股）。");

  const cashflow = rows.map((row, i) => {
    const base: Record<string, number | string> = {
      date: String(row.year),
      label: `FY${row.year}`,
      fcff: round090(row.fcff),
      discountedFcff: round090(discounted[i]),
    };
    if (mode === "assumption") {
      base.revenue = round090(row.revenue);
      base.ebit = round090(row.ebit);
      base.nopat = round090(row.nopat);
      base.da = round090(row.da);
      base.capex = round090(row.capex);
      base.deltaWc = round090(row.deltaWc);
    }
    return base as ComputeResult["cashflow"][number];
  });

  return {
    outputs: {
      enterpriseValue: round090(ev),
      equityValue: round090(equity),
      perShare: round090(equity / shares),
      pvExplicitFcff: round090(sum090(discounted)),
      pvTerminal: round090(pvTerminal),
      terminalPctEv: round090(pvTerminal / ev),
      forecastYears: years,
      wacc,
      terminalGrowth: g,
      balanceSheetDelta: bsDelta,
      cashBridgeDelta: cbDelta,
    },
    cashflow,
    cashflowSeries:
      mode === "assumption"
        ? [
            { key: "revenue", label: "收入" },
            { key: "ebit", label: "EBIT" },
            { key: "nopat", label: "NOPAT" },
            { key: "fcff", label: "FCFF" },
            { key: "discountedFcff", label: "折现 FCFF" },
          ]
        : [
            { key: "fcff", label: "FCFF" },
            { key: "discountedFcff", label: "折现 FCFF" },
          ],
    sensitivity: [],
    waterfall: [],
    warnings,
  };
}

// ── 0.9.0 审计层（快照：checks / warnings / sources / schedules / sensitivity） ──

interface CoreAuditCheck090 {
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

interface CoreWarning090 {
  code: string;
  message: string;
}

interface CoreSourceLimitation090 {
  id: string;
  title: string;
  locator: string;
  accessScope: "private-release";
  note: string;
}

const CORE_SOURCE_ID_090 = "valuation-workbench-seven-sheet";

const CORE_SOURCES_090: CoreSourceLimitation090[] = [
  {
    id: CORE_SOURCE_ID_090,
    title: "估值工作台 generic-dcf 七表模板（源工作簿）",
    locator: "私有内部模板（预测期三表 + DCF 假设表）",
    accessScope: "private-release",
    note: "源工作簿的预测期资产负债表校验未通过；本引擎为其公式的干净重建（非阻断提示，不代表已修复来源文件）。引擎未做 Excel 黄金回归（ADR-004 characterization-only）。",
  },
];

const TERMINAL_SHARE_WARN_THRESHOLD_090 = 0.85;
const TERMINAL_SHARE_CRITICAL_THRESHOLD_090 = 0.95;
const BALANCE_TOLERANCE_090 = 1e-6;

function num090(inputs: Inputs, key: string): number {
  const v = inputs[key] ?? VALUATION_MODEL_CORE_DEFAULTS_090[key];
  return typeof v === "string" ? parseFloat(v) : Number(v);
}

function str090(inputs: Inputs, key: string): string {
  return String(inputs[key] ?? VALUATION_MODEL_CORE_DEFAULTS_090[key] ?? "");
}

function buildCoreAudit090(inputs: Inputs, result: ComputeResult): {
  checks: CoreAuditCheck090[];
  structuredWarnings: CoreWarning090[];
  sources: CoreSourceLimitation090[];
} {
  const checks: CoreAuditCheck090[] = [];
  const structuredWarnings: CoreWarning090[] = [];
  const mode = str090(inputs, "mode");
  const wacc = num090(inputs, "wacc");
  const g = num090(inputs, "terminalGrowth");
  const shares = num090(inputs, "shares");
  const out = result.outputs;
  const rows = result.cashflow;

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

  const bsDelta = out.balanceSheetDelta;
  checks.push({
    id: "engine.balance_sheet_delta",
    scope: "engine",
    severity: "error",
    status: Number.isFinite(bsDelta) && Math.abs(bsDelta) <= BALANCE_TOLERANCE_090 ? "pass" : "fail",
    observed: bsDelta,
    expected: 0,
    tolerance: BALANCE_TOLERANCE_090,
    message: "三表配平偏差（资产−负债−权益）必须为 0（构造性配平）",
    blocking: true,
  });
  const cbDelta = out.cashBridgeDelta;
  checks.push({
    id: "engine.cash_bridge_delta",
    scope: "engine",
    severity: "error",
    status: Number.isFinite(cbDelta) && Math.abs(cbDelta) <= BALANCE_TOLERANCE_090 ? "pass" : "fail",
    observed: cbDelta,
    expected: 0,
    tolerance: BALANCE_TOLERANCE_090,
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

  const terminalShare = out.terminalPctEv;
  const terminalOk = Number.isFinite(terminalShare) && terminalShare <= TERMINAL_SHARE_WARN_THRESHOLD_090;
  checks.push({
    id: "run.terminal_share_concentration",
    scope: "run",
    severity: "warning",
    status: terminalOk ? "pass" : "fail",
    observed: Number.isFinite(terminalShare) ? Math.round(terminalShare * 10000) / 10000 : "non-finite",
    expected: `≤ ${TERMINAL_SHARE_WARN_THRESHOLD_090}`,
    message: Number.isFinite(terminalShare)
      ? terminalShare > TERMINAL_SHARE_CRITICAL_THRESHOLD_090
        ? `终值占 EV ${(terminalShare * 100).toFixed(1)}%（>95%）：估值主要由终值驱动，对 wacc−g 高度敏感`
        : `终值占 EV ${(terminalShare * 100).toFixed(1)}%（>85%）：明确期现金流占比低，估值对 wacc−g 高度敏感`
      : "终值占比不可得（EV 非有限）",
    blocking: false,
  });
  if (!terminalOk && Number.isFinite(terminalShare)) {
    structuredWarnings.push({
      code: "TERMINAL_VALUE_CONCENTRATION",
      message:
        terminalShare > TERMINAL_SHARE_CRITICAL_THRESHOLD_090
          ? `终值占 EV ${(terminalShare * 100).toFixed(1)}%，超过 95% 临界阈值：估值主要由终值驱动，结论需显式解释 wacc−g 假设`
          : `终值占 EV ${(terminalShare * 100).toFixed(1)}%，超过 85% 警告阈值：估值主要由终值驱动，对 wacc−g 高度敏感`,
    });
  }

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

  return { checks, structuredWarnings, sources: CORE_SOURCES_090 };
}

const SENSITIVITY_WACC_OFFSETS_090 = [-0.04, -0.02, 0, 0.02, 0.04];
const SENSITIVITY_G_OFFSETS_090 = [-0.02, -0.01, 0, 0.01, 0.02];

function buildCoreSensitivity090(rawInputs: Inputs): {
  rowLabel: string;
  colLabel: string;
  rows: number[];
  cols: number[];
  values: (number | null)[][];
  valueLabel: string;
  baseRowIndex: number;
  baseColIndex: number;
} {
  const effective: Inputs = { ...VALUATION_MODEL_CORE_DEFAULTS_090, ...rawInputs };
  const baseWacc = num090(effective, "wacc");
  const baseG = num090(effective, "terminalGrowth");
  const rows = SENSITIVITY_WACC_OFFSETS_090.map((d) => Math.round((baseWacc + d) * 1e6) / 1e6);
  const cols = SENSITIVITY_G_OFFSETS_090.map((d) => Math.round((baseG + d) * 1e6) / 1e6);
  const values = rows.map((wacc) =>
    cols.map((g) => {
      if (!(wacc > g)) return null;
      return computeValuationModelCore090({ ...effective, wacc, terminalGrowth: g }).outputs.perShare;
    }),
  );
  return {
    rowLabel: "WACC",
    colLabel: "永续增长 g",
    rows,
    cols,
    values,
    valueLabel: "每股价值（¥/股）",
    baseRowIndex: SENSITIVITY_WACC_OFFSETS_090.indexOf(0),
    baseColIndex: SENSITIVITY_G_OFFSETS_090.indexOf(0),
  };
}

function buildCoreSchedules090(inputs: Inputs, result: ComputeResult): Record<string, unknown> {
  const out = result.outputs;
  const netDebt = num090(inputs, "netDebt");
  const mode = str090(inputs, "mode");
  const income = result.cashflow.map((row) => ({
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
  const balance = result.cashflow.map((row) => {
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
  const dcf = {
    pvExplicitFcff: out.pvExplicitFcff,
    pvTerminal: out.pvTerminal,
    terminalPctEv: out.terminalPctEv,
    enterpriseValue: out.enterpriseValue,
    equityValue: out.equityValue,
    perShare: out.perShare,
    wacc: out.wacc,
    terminalGrowth: out.terminalGrowth,
    forecastYears: out.forecastYears,
    discountConvention: "mid-year" as const,
    terminalMethod: "gordon" as const,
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

/**
 * 0.9.0 冻结重放入口：以 0.9.0 发布时的完整管线（compute + 审计层 additive
 * 组装）重算，返回与发布时逐位一致的审计结果。忽略 live（0.10.0）结果。
 */
export function toCore090Result(inputs: Inputs): ComputeResult {
  const result = computeValuationModelCore090(inputs);
  const audit = buildCoreAudit090(inputs, result);
  // additive 审计字段经结构化展开（与 0.9.0 attachCoreAudit 的组装逐位一致）。
  return {
    ...result,
    ...audit,
    schedules: buildCoreSchedules090(inputs, result),
    sensitivityGrid: buildCoreSensitivity090(inputs),
  } as ComputeResult;
}
