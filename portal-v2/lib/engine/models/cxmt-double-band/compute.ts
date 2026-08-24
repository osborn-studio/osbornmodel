/**
 * WP-25 双路径计算核心（规格 §8.1–§8.3；公式证据 = WP-24 characterization）。
 *
 * 两条路径严格独立：各自的命名空间、各自的必填 WACC/g（无 shared 回落），
 * 中间现金流互不可见；汇总层只做 ordered-envelope-v1 排序包络，
 * 不存在任何隐藏加权平均。主入口是同步纯函数，兼容
 * ModelDefinition.compute 的 `(inputs) => result` 契约；intermediateHash/
 * outputHash 用本地同步内容哈希（hash.ts，cxmt-local-hash-v1），不依赖
 * Node crypto 与异步 Web Crypto——持久化 run 的密码学 SHA-256 信封仍由
 * 共享 digest 服务负责。
 */
import {
  CXMT_BAND_RULE,
  CXMT_ENGINE_VERSION,
  CXMT_INPUT_SCHEMA_VERSION,
  CxmtInputError,
  type CyclePathResult,
  type CxmtInputs,
  type CxmtResult,
  type ParadigmPathResult,
} from "./definition";
import {
  CXMT_DEFAULT_INPUTS,
  CXMT_KNOWN_LIMITS,
  CXMT_PROVENANCE,
  cxCopyDefaultInputs,
} from "./defaults";
import { buildAudit } from "./audit";
import { validateCxmtInputs } from "./validation";
import { canonicalDigestSync } from "./hash";
import type { ModelDefinition } from "../../types";

const midYearPv = (values: number[], wacc: number) => values.map((v, i) => v / Math.pow(1 + wacc, i + 0.5));
const gordonTv = (lastFcff: number, wacc: number, g: number) => (lastFcff * (1 + g)) / (wacc - g);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** 周期路径（DCF_Valuation 行系）：显式 FCFF + 归一化终值 FCFF 的 Gordon DCF。 */
export function computeCyclePath(inputs: CxmtInputs): Omit<CyclePathResult, "intermediateHash"> {
  const { shared, cycle } = inputs;
  const wacc = cycle.wacc;
  const g = cycle.g;
  const scale = cycle.fcffScale ?? 1;
  const fcff = cycle.fcff.map((v) => v * scale);
  const pv = midYearPv(fcff, wacc);
  const sumPv = sum(pv);
  const n = fcff.length;
  const terminalNormalizedFcff = cycle.terminalNormalizedFcff * scale;
  const tv = gordonTv(terminalNormalizedFcff, wacc, g);
  const pvTv = tv / Math.pow(1 + wacc, n);
  const ev = sumPv + pvTv;
  const equity = ev - shared.netDebt;
  const perShare = equity / shared.shares;
  return {
    inputs: {
      fcff: [...fcff],
      terminalNormalizedFcff,
      wacc,
      g,
      fcffScale: scale,
    },
    fcff,
    pv,
    intermediates: { fcff, pv, terminalNormalizedFcff },
    sumPvFcff: sumPv,
    terminalValue: tv,
    pvTerminal: pvTv,
    enterpriseValue: ev,
    equityValue: equity,
    perShare,
    terminalShareOfEv: pvTv / ev,
  };
}

/** 范式路径（Paradigm_Band 行系）：收入驱动自建 FCFF + 终值毛利率调整 + 少数股东扣减。 */
export function computeParadigmPath(inputs: CxmtInputs): Omit<ParadigmPathResult, "intermediateHash"> {
  const { shared, paradigm } = inputs;
  const wacc = paradigm.wacc;
  const g = paradigm.g;
  const revenue = [...paradigm.revenue];
  const margins = [...paradigm.grossMargin];
  const opex = paradigm.opexRatio;
  const netIncome = revenue.map((r, i) => r * margins[i] * (1 - opex) * (1 - paradigm.tax[i]));
  const deltaWc = revenue.map((r) => r * paradigm.wcRatio);
  const fcff = netIncome.map((ni, i) => ni + paradigm.da[i] - paradigm.capex[i] - deltaWc[i]);
  const pv = midYearPv(fcff, wacc);
  const sumPv = sum(pv);
  const n = fcff.length;
  const lastTax = paradigm.tax[n - 1];
  const terminalAdjustment = revenue[n - 1] * (paradigm.terminalGrossMargin - margins[n - 1]) * (1 - lastTax);
  const tv = gordonTv(fcff[n - 1] + terminalAdjustment, wacc, g);
  const pvTv = tv / Math.pow(1 + wacc, n);
  const ev = sumPv + pvTv;
  const equity = (ev - shared.netDebt) * (1 - paradigm.minorityInterestRatio);
  const perShare = equity / shared.shares;
  return {
    inputs: {
      revenue,
      grossMargin: margins,
      opexRatio: opex,
      tax: [...paradigm.tax],
      da: [...paradigm.da],
      capex: [...paradigm.capex],
      wcRatio: paradigm.wcRatio,
      terminalGrossMargin: paradigm.terminalGrossMargin,
      minorityInterestRatio: paradigm.minorityInterestRatio,
      wacc,
      g,
    },
    fcff,
    pv,
    intermediates: { revenue, grossMargin: margins, netIncome, deltaWc, fcff, pv, terminalAdjustment },
    netIncome,
    deltaWc,
    terminalAdjustment,
    sumPvFcff: sumPv,
    terminalValue: tv,
    pvTerminal: pvTv,
    enterpriseValue: ev,
    equityValue: equity,
    perShare,
    terminalShareOfEv: pvTv / ev,
  };
}

/**
 * 主入口（同步、权威）：校验（fail-closed，任一违规抛 CxmtInputError）→
 * 双路径独立计算 → 排序包络 → 审计组装 → canonical 输出哈希。
 * 同版本同输入，全部哈希与数值逐位相同。
 */
export function computeCxmtDoubleBand(raw: unknown): CxmtResult {
  const errors = validateCxmtInputs(raw);
  if (errors.length) throw new CxmtInputError(errors);
  const inputs = raw as CxmtInputs;

  const cycle = computeCyclePath(inputs);
  const paradigm = computeParadigmPath(inputs);

  const cycleHash = canonicalDigestSync(cycle.intermediates);
  const paradigmHash = canonicalDigestSync(paradigm.intermediates);

  const band = {
    rule: CXMT_BAND_RULE,
    lower: Math.min(cycle.perShare, paradigm.perShare),
    upper: Math.max(cycle.perShare, paradigm.perShare),
  };

  const { checks, warnings: structuredWarnings } = buildAudit(inputs, {
    cycle: { wacc: cycle.inputs.wacc, g: cycle.inputs.g, perShare: cycle.perShare },
    paradigm: { wacc: paradigm.inputs.wacc, g: paradigm.inputs.g, perShare: paradigm.perShare },
    band,
  });

  // ComputeResult 通用投影（定义与空数组语义见 definition.CxmtResult 注释）：
  // outputs 为有意义的每股/带端点与 EV/权益桥摘要；cashflow 逐 canonical 期间
  // 对齐两条路径的 FCFF/PV 行系，cashflowSeries 给出对应数值列描述符。
  const periods = inputs.periods;
  const cashflow = periods.map((period, i) => ({
    date: period,
    label: period,
    cycleFcff: cycle.fcff[i],
    cyclePv: cycle.pv[i],
    paradigmFcff: paradigm.fcff[i],
    paradigmPv: paradigm.pv[i],
  }));
  const cashflowSeries = [
    { key: "cycleFcff", label: "Cycle path FCFF (亿元)" },
    { key: "cyclePv", label: "Cycle path PV (亿元)" },
    { key: "paradigmFcff", label: "Paradigm path FCFF (亿元)" },
    { key: "paradigmPv", label: "Paradigm path PV (亿元)" },
  ];
  const outputs: Record<string, number> = {
    cyclePerShare: cycle.perShare,
    paradigmPerShare: paradigm.perShare,
    bandLower: band.lower,
    bandUpper: band.upper,
    cycleEnterpriseValue: cycle.enterpriseValue,
    cycleEquityValue: cycle.equityValue,
    cycleTerminalShareOfEv: cycle.terminalShareOfEv,
    paradigmEnterpriseValue: paradigm.enterpriseValue,
    paradigmEquityValue: paradigm.equityValue,
    paradigmTerminalShareOfEv: paradigm.terminalShareOfEv,
  };

  const result: CxmtResult = {
    outputs,
    cashflow,
    cashflowSeries,
    // 空数组 = 显式不适用（WP-25 engine-only equity DCF，无 IRR/MOIC 网格与开发瀑布）
    sensitivity: [],
    waterfall: [],
    cycle: { ...cycle, intermediateHash: cycleHash },
    paradigm: {
      ...paradigm,
      intermediateHash: paradigmHash,
    },
    confirmedBand: band,
    checks,
    warnings: structuredWarnings.map((w) => w.message),
    structuredWarnings,
    knownLimits: CXMT_KNOWN_LIMITS,
    provenance: CXMT_PROVENANCE,
    engineVersion: CXMT_ENGINE_VERSION,
    inputSchemaVersion: CXMT_INPUT_SCHEMA_VERSION,
    outputHash: "",
  };
  result.outputHash = canonicalDigestSync({
    engineVersion: CXMT_ENGINE_VERSION,
    inputSchemaVersion: CXMT_INPUT_SCHEMA_VERSION,
    band,
    cycle: { ...cycle, intermediateHash: cycleHash },
    paradigm: { ...paradigm, intermediateHash: paradigmHash },
  });
  return result;
}

export { CXMT_DEFAULT_INPUTS, cxCopyDefaultInputs };

/**
 * 编译期断言（blocker B）：主入口无需任何包装即可赋给共享
 * ModelDefinition["compute"]（参数逆变兼容 unknown，返回值由
 * CxmtResult extends ComputeResult 保证）。不修改共享 types.ts、
 * 不放宽其它引擎。运行时非 Promise 的校验见 tests CX-S-001。
 */
export const cxmtComputeAssignable: ModelDefinition["compute"] = computeCxmtDoubleBand;
