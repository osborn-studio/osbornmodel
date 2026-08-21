import type { CashflowRow, ComputeResult, Inputs } from "../../types";
import {
  parseFcffSeries,
  parseNumericSeries,
  validateValuationModelCore,
} from "./validation";

/**
 * Core 本地敏感性矩阵契约（0.10.0 版本化输出）：
 *  - WACC ≤ g 等无有效解的格点为 null（不编造数值）；
 *  - metric 为 perShare（共享 SensitivityGrid 只声明 irr/moic——legacy 引擎口径，
 *    不为 Core 放宽共享类型面）；
 *  - valueLabel / baseRowIndex / baseColIndex 为 0.10.0 起的展示元数据（additive）。
 * 与共享 SensitivityGrid 保持结构同形（本地联合 + 适配器，不改共享引擎源）。
 */
export interface CoreSensitivityGrid {
  title: string;
  rowLabel: string;
  colLabel: string;
  rows: number[];
  cols: number[];
  values: (number | null)[][];
  metric: "perShare";
  rowFormat?: "pct" | "currency" | "number";
  colFormat?: "pct" | "currency" | "number";
  valueLabel?: string;
  baseRowIndex?: number;
  baseColIndex?: number;
}

/**
 * 通用估值核心计算引擎（0.10.0：真·三表 roll-forward）。
 *
 * DCF 口径与 0.9.0 保持经济等价（assumption 模式默认向量的 EV/股权/每股逐位
 * 不变）：FCFF = NOPAT + D&A − CapEx − ΔWC，mid-year 折现 + Gordon 终值。
 * 在此之上，0.10.0 在引擎内（非 UI）实现显式可审计的资产负债表 / 现金流量表
 * roll-forward：
 *  - 营运资本：wc_t = wc_{t-1} + ΔWC_t；
 *  - PP&E：ppe_t = ppe_{t-1} + CapEx_t − D&A_t；
 *  - 留存收益：equity_t = equity_{t-1} + NI_t（无杠杆模型，NI = NOPAT，不分红）；
 *  - 现金：cash_t = cash_{t-1} + FCFF_t + revolverDraw_t − cashSweep_t，
 *    其中 revolverDraw_t = max(0, −(cash_{t-1} + FCFF_t))（现金不足时显式提取
 *    循环贷记，同额计入债务），cashSweep 恒为 0（无现金扫偿，披露为口径限制）；
 *  - 债务：debt_t = debt_{t-1} + revolverDraw_t − cashSweep_t，
 *    期初债务 = 净债务 + 期初现金。
 * 配平校验（engine.bs_balance / engine.cash_bridge）分别从两侧独立计算：
 * assets_t = cash + ppe + wc 与 liabilitiesAndEquity_t = debt + equity 相减；
 * 现金桥 = 期末现金 − (期初现金 + ΣFCFF + Σrevolver − Σsweep)。任何行间公式
 * 改动都会使二者非 0。
 * 期初资产负债表必须配平（fail-closed，见 validation.ts）。
 * 敏感性矩阵（WACC × g）为 0.10.0 的版本化输出（进入 outputHash）。
 */

export const VALUATION_MODEL_CORE_DEFAULTS: Inputs = {
  mode: "assumption",
  wacc: 0.1,
  terminalGrowth: 0.025,
  netDebt: 100,
  shares: 100,
  baseYear: 2026,
  openingCash: 100,
  // 期初资产负债表（0.10.0）：默认向量满足期初配平 100+500+40 = 200+440
  openingPpe: 500,
  openingWorkingCapital: 40,
  openingEquity: 440,
  // assumption 模式（同 valuation-workbench generic-dcf defaults）
  baseRevenue: 1000,
  forecastYears: 5,
  revenueGrowth: 0.08,
  grossMargin: 0.45,
  opexRatio: 0.25,
  taxRate: 0.2,
  daRatio: 0.04,
  capexRatio: 0.05,
  wcRatio: 0.02,
  // statement 模式（0.10.0）：六序列内洽（EBIT×0.8+D&A−CapEx−ΔWC = FCFF）
  statementFcff: "164; 179; 194; 209; 224",
  statementRevenue: "1100; 1200; 1300; 1400; 1500",
  statementEbit: "220; 240; 260; 280; 300",
  statementDa: "50; 55; 60; 65; 70",
  statementCapex: "60; 66; 72; 78; 84",
  statementDeltaWc: "2; 2; 2; 2; 2",
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const pvSeries = (values: number[], wacc: number) => values.map((value, i) => value / Math.pow(1 + wacc, i + 0.5));
const terminalValue = (fcff: number, wacc: number, g: number) => (fcff * (1 + g)) / (wacc - g);
const round = (value: number, digits = 6) => Math.round((value + Number.EPSILON) * 10 ** digits) / 10 ** digits;

/** 声明式输入边界（与 definition.ts 的 wacc / terminalGrowth 字段声明一致）。 */
export const WACC_BOUNDS = { min: 0.001, max: 0.5 } as const;
export const TERMINAL_GROWTH_BOUNDS = { min: -0.1, max: 0.1 } as const;

interface ForecastRow {
  year: number;
  revenue: number;
  ebit: number;
  nopat: number;
  da: number;
  capex: number;
  deltaWc: number;
  fcff: number;
}

/** assumption 模式：由增速/利润率/再投资比率自建 FCFF（七表模板逻辑，与 0.9.0 逐位一致）。 */
function buildAssumptionRows(inputs: Inputs, years: number, baseYear: number): ForecastRow[] {
  const rows: ForecastRow[] = [];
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

/** statement 模式（0.10.0）：六个显式报表序列（经营科目可得，勾稽已在 validation 校验）。 */
function buildStatementRows(inputs: Inputs, baseYear: number): ForecastRow[] {
  const fcff = parseFcffSeries(inputs.statementFcff);
  const revenue = parseNumericSeries(inputs.statementRevenue, "statementRevenue", { minLength: 3, maxLength: 15 });
  const ebit = parseNumericSeries(inputs.statementEbit, "statementEbit", { minLength: 3, maxLength: 15 });
  const da = parseNumericSeries(inputs.statementDa, "statementDa", { minLength: 3, maxLength: 15 });
  const capex = parseNumericSeries(inputs.statementCapex, "statementCapex", { minLength: 3, maxLength: 15 });
  const deltaWc = parseNumericSeries(inputs.statementDeltaWc, "statementDeltaWc", { minLength: 3, maxLength: 15 });
  if (!fcff.ok) throw new Error(fcff.error);
  if (!revenue.ok) throw new Error(revenue.error);
  if (!ebit.ok) throw new Error(ebit.error);
  if (!da.ok) throw new Error(da.error);
  if (!capex.ok) throw new Error(capex.error);
  if (!deltaWc.ok) throw new Error(deltaWc.error);
  const tax = Number(inputs.taxRate);
  return fcff.values.map((f, i) => ({
    year: baseYear + i,
    revenue: revenue.values[i],
    ebit: ebit.values[i],
    nopat: ebit.values[i] * (1 - tax),
    da: da.values[i],
    capex: capex.values[i],
    deltaWc: deltaWc.values[i],
    fcff: f,
  }));
}

// ── 三表 roll-forward（0.10.0 核心） ────────────────────────────────────────

export interface BalanceRow {
  year: string;
  cash: number;
  ppe: number;
  workingCapital: number;
  assets: number;
  debt: number;
  equity: number;
  liabilitiesAndEquity: number;
  delta: number;
}

export interface CashFlowStatementRow {
  year: string;
  netIncome: number;
  da: number;
  capex: number;
  deltaWc: number;
  fcff: number;
  revolverDraw: number;
  cashSweep: number;
  netChangeInCash: number;
  endingCash: number;
}

export interface IncomeStatementRow extends ForecastRow {
  label: string;
}

export interface ThreeStatementSchedules {
  income: IncomeStatementRow[];
  balance: BalanceRow[];
  cashFlow: CashFlowStatementRow[];
  /** 期初配平残差（validation 已 fail-closed，此处为审计观测值）。 */
  openingBalanceDelta: number;
  /** statement 模式 FCFF 勾稽最大绝对偏差（assumption 模式为构造性 0）。 */
  statementFcffMaxDeviation: number;
}

export interface RollForwardOpening {
  cash: number;
  ppe: number;
  workingCapital: number;
  debt: number;
  equity: number;
}

/**
 * 显式逐行 roll-forward：输入为预测经营行 + 期初余额，输出资产负债表 /
 * 现金流量表日程。资产侧（cash+ppe+wc）与负债权益侧（debt+equity）独立累计，
 * delta 为两侧相减（非构造性恒等式）。
 */
export function rollForwardThreeStatements(
  rows: ForecastRow[],
  opening: RollForwardOpening,
  statementFcffMaxDeviation: number,
): ThreeStatementSchedules {
  let { cash, ppe, workingCapital, debt, equity } = opening;
  const balance: BalanceRow[] = [];
  const cashFlow: CashFlowStatementRow[] = [];
  const income: IncomeStatementRow[] = [];
  for (const row of rows) {
    const preFinancingCash = cash + row.fcff;
    const revolverDraw = Math.max(0, -preFinancingCash); // 现金不足 → 显式循环贷记
    const cashSweep = 0; // 无现金扫偿（口径限制，见 limitations）
    const netChangeInCash = row.fcff + revolverDraw - cashSweep;
    cash += netChangeInCash;
    ppe += row.capex - row.da;
    workingCapital += row.deltaWc;
    debt += revolverDraw - cashSweep;
    equity += row.nopat; // 留存收益（无杠杆模型：NI = NOPAT，不分红）
    const assets = cash + ppe + workingCapital;
    const liabilitiesAndEquity = debt + equity;
    balance.push({
      year: `FY${row.year}`,
      cash, ppe, workingCapital, assets, debt, equity, liabilitiesAndEquity,
      delta: assets - liabilitiesAndEquity,
    });
    cashFlow.push({
      year: `FY${row.year}`,
      netIncome: row.nopat,
      da: row.da,
      capex: row.capex,
      deltaWc: row.deltaWc,
      fcff: row.fcff,
      revolverDraw,
      cashSweep,
      netChangeInCash,
      endingCash: cash,
    });
    income.push({ ...row, label: `FY${row.year}` });
  }
  return { income, balance, cashFlow, openingBalanceDelta: 0, statementFcffMaxDeviation };
}

// ── DCF（口径与 0.9.0 一致） ────────────────────────────────────────────────

export function dcfMetrics(fcff: number[], wacc: number, g: number, netDebt: number, shares: number) {
  const discounted = pvSeries(fcff, wacc);
  const tv = terminalValue(fcff[fcff.length - 1], wacc, g);
  const pvTerminal = tv / Math.pow(1 + wacc, fcff.length);
  const ev = sum(discounted) + pvTerminal;
  const equity = ev - netDebt;
  return { discounted, tv, pvTerminal, ev, equity, perShare: equity / shares };
}

// ── 敏感性矩阵（0.10.0 版本化输出） ────────────────────────────────────────

const SENSITIVITY_WACC_OFFSETS = [-0.04, -0.02, 0, 0.02, 0.04];
const SENSITIVITY_G_OFFSETS = [-0.02, -0.01, 0, 0.01, 0.02];

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * WACC × 永续增长敏感性：网格坐标在声明的 WACC/g 输入边界内构造（clamp），
 * 每格用引擎自身 DCF 公式对同一 FCFF 序列完整重算每股价值；WACC ≤ g 的格点
 * 为 null。任何非有限结果一律 null（对任意合法基础输入不崩溃）。
 */
export function buildValuationSensitivityGrid(
  fcff: number[],
  baseWacc: number,
  baseG: number,
  netDebt: number,
  shares: number,
): CoreSensitivityGrid {
  const rows = [...new Set(
    SENSITIVITY_WACC_OFFSETS.map((d) => round(clamp(baseWacc + d, WACC_BOUNDS.min, WACC_BOUNDS.max), 6)),
  )];
  const cols = [...new Set(
    SENSITIVITY_G_OFFSETS.map((d) => round(clamp(baseG + d, TERMINAL_GROWTH_BOUNDS.min, TERMINAL_GROWTH_BOUNDS.max), 6)),
  )];
  const values = rows.map((wacc) =>
    cols.map((g) => {
      if (!(wacc > g)) return null; // Gordon 分母非正：无有效值，不编造。
      const perShare = dcfMetrics(fcff, wacc, g, netDebt, shares).perShare;
      return Number.isFinite(perShare) ? round(perShare) : null;
    }),
  );
  const baseRowIndex = rows.indexOf(round(clamp(baseWacc, WACC_BOUNDS.min, WACC_BOUNDS.max), 6));
  const baseColIndex = cols.indexOf(round(clamp(baseG, TERMINAL_GROWTH_BOUNDS.min, TERMINAL_GROWTH_BOUNDS.max), 6));
  return {
    title: "敏感性分析：每股价值（¥/股）",
    rowLabel: "WACC",
    colLabel: "永续增长 g",
    rows,
    cols,
    values,
    metric: "perShare",
    rowFormat: "pct",
    colFormat: "pct",
    valueLabel: "每股价值（¥/股）",
    baseRowIndex: Math.max(0, baseRowIndex),
    baseColIndex: Math.max(0, baseColIndex),
  };
}

export interface CoreSchedulesV2 extends ThreeStatementSchedules {
  dcf: {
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
  };
  limitations: string[];
}

/** 0.10.0 compute 结果：ComputeResult + 版本化 schedules / 可空 sensitivity。
 * sensitivity 为 Core 本地类型（可空格点），对共享 ComputeResult 面做恒等适配
 * （见 definition.ts 的本地安全适配），不为 Core 改共享类型面。 */
export interface ValuationModelCoreResult extends Omit<ComputeResult, "sensitivity"> {
  schedules: CoreSchedulesV2;
  sensitivity: [CoreSensitivityGrid, ...CoreSensitivityGrid[]];
}

export function computeValuationModelCore(raw: Inputs): ValuationModelCoreResult {
  const inputs = { ...VALUATION_MODEL_CORE_DEFAULTS, ...raw };
  const errors = validateValuationModelCore(inputs);
  if (errors.length > 0) throw new Error(errors.join("；"));

  const mode = (inputs.mode as string) ?? "assumption";
  const wacc = Number(inputs.wacc);
  const g = Number(inputs.terminalGrowth);
  const shares = Number(inputs.shares);
  const netDebt = Number(inputs.netDebt);
  const openingCash = Number(inputs.openingCash);
  const baseYear = Math.trunc(Number(inputs.baseYear));

  let rows: ForecastRow[];
  let statementFcffMaxDeviation = 0;
  if (mode === "statement") {
    rows = buildStatementRows(inputs, baseYear);
    statementFcffMaxDeviation = Math.max(
      ...rows.map((row) => Math.abs(row.nopat + row.da - row.capex - row.deltaWc - row.fcff)),
    );
  } else {
    const years = Math.trunc(Number(inputs.forecastYears));
    rows = buildAssumptionRows(inputs, years, baseYear);
  }

  const fcffSeries = rows.map((row) => row.fcff);
  const years = rows.length;
  const { discounted, pvTerminal, ev, equity, perShare } = dcfMetrics(fcffSeries, wacc, g, netDebt, shares);

  // 三表 roll-forward（期初配平已由 validation fail-closed 保证）
  const debt0 = netDebt + openingCash;
  const openingBalanceDelta =
    (openingCash + Number(inputs.openingPpe) + Number(inputs.openingWorkingCapital)) -
    (debt0 + Number(inputs.openingEquity));
  const schedules = rollForwardThreeStatements(
    rows,
    {
      cash: openingCash,
      ppe: Number(inputs.openingPpe),
      workingCapital: Number(inputs.openingWorkingCapital),
      debt: debt0,
      equity: Number(inputs.openingEquity),
    },
    statementFcffMaxDeviation,
  );
  schedules.openingBalanceDelta = openingBalanceDelta;

  const finalBalance = schedules.balance[years - 1];
  const bsDelta = round(finalBalance.delta, 9);
  const totalRevolver = sum(schedules.cashFlow.map((row) => row.revolverDraw));
  const totalSweep = sum(schedules.cashFlow.map((row) => row.cashSweep));
  const cbDelta = round(finalBalance.cash - (openingCash + sum(fcffSeries) + totalRevolver - totalSweep), 9);

  const warnings: string[] = [
    // 非阻断：来源工作簿（七表模板）的预测期资产负债表校验未通过，本引擎为干净重建。
    "来源警告（非阻断）：来源工作簿的预测期资产负债表校验未通过；本引擎为公式重建，不代表已修复来源文件。",
  ];
  if (Math.abs(bsDelta) > 1e-6) warnings.push(`三表配平偏差 ${bsDelta} 超出容差，请检查行间公式。`);
  if (Math.abs(cbDelta) > 1e-6) warnings.push(`现金桥偏差 ${cbDelta} 超出容差，请检查期初现金与 FCFF 序列。`);
  if (totalRevolver > 0) {
    warnings.push(`预测期出现现金缺口，显式提取循环贷款累计 ${round(totalRevolver, 6)} ¥亿（同额计入债务，不计利息费用——无杠杆口径限制）。`);
  }
  warnings.push("无杠杆三表口径：NI = NOPAT（不含利息费用），不分红、无现金扫偿（cashSweep=0），债务仅因循环贷记增加。");
  warnings.push("使用前必须统一收入、净债务与股本单位（默认 ¥亿 / 亿股 / 元每股）。");

  const cashflow: CashflowRow[] = rows.map((row, i) => ({
    date: String(row.year),
    label: `FY${row.year}`,
    revenue: round(row.revenue),
    ebit: round(row.ebit),
    nopat: round(row.nopat),
    da: round(row.da),
    capex: round(row.capex),
    deltaWc: round(row.deltaWc),
    fcff: round(row.fcff),
    discountedFcff: round(discounted[i]),
    endingCash: round(schedules.cashFlow[i].endingCash),
  }));

  const fullSchedules: CoreSchedulesV2 = {
    ...schedules,
    dcf: {
      pvExplicitFcff: round(sum(discounted)),
      pvTerminal: round(pvTerminal),
      terminalPctEv: round(pvTerminal / ev),
      enterpriseValue: round(ev),
      equityValue: round(equity),
      perShare: round(perShare),
      wacc,
      terminalGrowth: g,
      forecastYears: years,
      discountConvention: "mid-year",
      terminalMethod: "gordon",
    },
    limitations: [
      "无杠杆（unlevered）三表口径：损益为 EBIT 及其税后净额（NI = NOPAT），不含利息费用与利息税盾；如需杠杆口径须另行建模。",
      "现金富余不扫偿债务（cashSweep = 0）；现金不足时显式提取循环贷款（revolver，不计利息费用），同额计入债务。",
      "不模拟分红与增发：留存收益滚存 = 逐期 NI。",
      "来源工作簿的预测期资产负债表校验未通过（非阻断披露）。",
    ],
  };

  const sensitivity: [CoreSensitivityGrid, ...CoreSensitivityGrid[]] = [
    buildValuationSensitivityGrid(fcffSeries, wacc, g, netDebt, shares),
  ];

  return {
    outputs: {
      enterpriseValue: round(ev),
      equityValue: round(equity),
      perShare: round(perShare),
      pvExplicitFcff: round(sum(discounted)),
      pvTerminal: round(pvTerminal),
      terminalPctEv: round(pvTerminal / ev),
      forecastYears: years,
      wacc,
      terminalGrowth: g,
      balanceSheetDelta: bsDelta,
      cashBridgeDelta: cbDelta,
      endingCash: round(finalBalance.cash),
      openingBalanceDelta: round(openingBalanceDelta, 9),
    },
    cashflow,
    cashflowSeries: [
      { key: "revenue", label: "收入" },
      { key: "ebit", label: "EBIT" },
      { key: "nopat", label: "NOPAT" },
      { key: "fcff", label: "FCFF" },
      { key: "discountedFcff", label: "折现 FCFF" },
      { key: "endingCash", label: "期末现金" },
    ],
    sensitivity,
    waterfall: [],
    warnings,
    schedules: fullSchedules,
  };
}
