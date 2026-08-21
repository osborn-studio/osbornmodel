/**
 * WP-25 双路径计算核心（规格 §8.1–§8.3；公式证据 = WP-24 characterization）。
 *
 * 两条路径严格独立：各自的命名空间、各自的 WACC/g（per-path 覆盖强制隔离），
 * 中间现金流互不可见；汇总层只做 ordered-envelope-v1 排序包络，
 * 不存在任何隐藏加权平均。哈希基于 Web Crypto（edge 兼容），
 * 因此主入口是 async；数值路径本身是纯函数。
 */
import { canonicalDigest } from "../../digest";
import {
  CXMT_BAND_RULE,
  CXMT_ENGINE_VERSION,
  CXMT_INPUT_SCHEMA_VERSION,
  CxmtInputError,
  type CxmtInputs,
  type CxmtPathResult,
  type CxmtResult,
} from "./definition";
import { CXMT_DEFAULT_INPUTS, CXMT_KNOWN_LIMITS, CXMT_PROVENANCE } from "./defaults";
import { buildAudit } from "./audit";
import { validateCxmtInputs } from "./validation";

const midYearPv = (values: number[], wacc: number) => values.map((v, i) => v / Math.pow(1 + wacc, i + 0.5));
const gordonTv = (lastFcff: number, wacc: number, g: number) => (lastFcff * (1 + g)) / (wacc - g);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** 周期路径（DCF_Valuation 行系）：显式 FCFF + 归一化终值 FCFF 的 Gordon DCF。 */
export function computeCyclePath(inputs: CxmtInputs): Omit<CxmtPathResult, "intermediateHash"> {
  const { shared, cycle } = inputs;
  const wacc = cycle.wacc ?? shared.wacc;
  const g = cycle.g ?? shared.g;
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
    inputs: { wacc, g, ...(scale !== 1 ? { fcffScale: scale } : {}) },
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
export function computeParadigmPath(inputs: CxmtInputs): Omit<CxmtPathResult, "intermediateHash"> & {
  netIncome: number[];
  deltaWc: number[];
  terminalAdjustment: number;
} {
  const { shared, paradigm } = inputs;
  const wacc = paradigm.wacc ?? shared.wacc;
  const g = paradigm.g ?? shared.g;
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
    inputs: { wacc, g },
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
 * 主入口：校验（fail-closed，任一违规抛 CxmtInputError）→ 双路径独立计算 →
 * 排序包络 → 审计组装 → canonical 输出哈希。同版本同输入输出哈希必相同。
 */
export async function computeCxmtDoubleBand(raw: unknown): Promise<CxmtResult> {
  const errors = validateCxmtInputs(raw);
  if (errors.length) throw new CxmtInputError(errors);
  const inputs = raw as CxmtInputs;

  const cycle = computeCyclePath(inputs);
  const paradigm = computeParadigmPath(inputs);

  const cycleHash = await canonicalDigest(cycle.intermediates);
  const paradigmHash = await canonicalDigest(paradigm.intermediates);

  const band = {
    rule: CXMT_BAND_RULE,
    lower: Math.min(cycle.perShare, paradigm.perShare),
    upper: Math.max(cycle.perShare, paradigm.perShare),
  };

  const { checks, warnings } = buildAudit(inputs, {
    cycle: { wacc: cycle.inputs.wacc, g: cycle.inputs.g, perShare: cycle.perShare },
    paradigm: { wacc: paradigm.inputs.wacc, g: paradigm.inputs.g, perShare: paradigm.perShare },
    band,
  });

  const result: CxmtResult = {
    cycle: { ...cycle, intermediateHash: cycleHash },
    paradigm: {
      ...paradigm,
      intermediateHash: paradigmHash,
    },
    confirmedBand: band,
    checks,
    warnings,
    knownLimits: CXMT_KNOWN_LIMITS,
    provenance: CXMT_PROVENANCE,
    engineVersion: CXMT_ENGINE_VERSION,
    inputSchemaVersion: CXMT_INPUT_SCHEMA_VERSION,
    outputHash: "",
  };
  result.outputHash = await canonicalDigest({
    engineVersion: CXMT_ENGINE_VERSION,
    inputSchemaVersion: CXMT_INPUT_SCHEMA_VERSION,
    band,
    cycle: { ...cycle, intermediateHash: cycleHash },
    paradigm: { ...paradigm, intermediateHash: paradigmHash },
  });
  return result;
}

export { CXMT_DEFAULT_INPUTS };
