/**
 * WP-27：cxmt-double-band 的 ModelDefinition 适配器（工作台接入层）。
 *
 * 不重复任何公式：每次运行都从冻结的 canonical 嵌套默认值
 * （CXMT_DEFAULT_INPUTS，WP-24 characterization 黄金 fixture）取一份
 * fresh deep copy（cxCopyDefaultInputs），再把少数扁平可编辑字段投影进
 * 对应命名空间，最后调用 computeCxmtDoubleBand（WP-25 引擎，逐字节不变）。
 *
 * 失败关闭（WP-27 复审修复）：
 *  - 未知 key / 跨模型（cross-skill）数据 → 拒绝（CxmtAdapterError，不透传、
 *    不回落、不静默忽略）；
 *  - 已声明的 key 若显式提供了非有限数值或错误类型 → 拒绝（同上）；
 *  - 缺失的已声明 key → canonical 默认值（唯一允许的回落）。
 *
 * 加性扩展（WP-27 复审修复，不改动引擎结果字节）：
 *  - workbenchContext：生效输入/单位/期间/折现惯例回显（frozen、copy-safe），
 *    UI 直接渲染这些值，绝不在 JSX 里重算 EV−equity / equity÷perShare；
 *  - sources：直接派生自不可变 provenance（sourceFiles 校验和 + 提取元数据），
 *    供 withDerivedAuditMetadata 持久化 sourceReferences；
 *  - workbenchKnownLimits：workbench 安全限制投影——历史公式版本数值锚点
 *    被排除（引擎 knownLimits 原文逐字节保留在引擎结果中）。
 */
import type { InputField, Inputs, ModelDefinition, OutputSpec } from "../../types";
import { computeCxmtDoubleBand } from "./compute";
import {
  CXMT_DEFAULT_INPUTS,
  CXMT_FORBIDDEN_STALE_ANCHORS,
  CXMT_PROVENANCE,
  cxCopyDefaultInputs,
} from "./defaults";
import { CXMT_CANONICAL_UNITS } from "./definition";
import type { CxmtResult } from "./definition";

const d = CXMT_DEFAULT_INPUTS;

/** 适配器本地校验错误（typed）：路由层据此返回 422 而非 500。 */
export interface CxmtAdapterViolation {
  code: "UNKNOWN_INPUT_KEY" | "NON_FINITE_OR_WRONG_TYPE";
  path: string;
  message: string;
}

export class CxmtAdapterError extends Error {
  readonly errors: CxmtAdapterViolation[];

  constructor(errors: CxmtAdapterViolation[]) {
    super(`cxmt-double-band adapter validation failed: ${errors.map((e) => `${e.path} [${e.code}] ${e.message}`).join("; ")}`);
    this.name = "CxmtAdapterError";
    this.errors = errors;
  }
}

/**
 * workbench 渲染上下文回显：UI 只渲染，不推导（frozen / copy-safe）。
 * WP-27 acceptance：所有单位/币种/期间/折现惯例与路径本地 WACC/g 原值
 * 都以直接字段提供——UI / 证据 / 审计助手只能从这里读取，不得自嵌常量。
 */
export interface CxmtWorkbenchContext {
  effectiveInput: {
    netDebt: number;
    shares: number;
    currentPrice: number;
  };
  cycleWacc: number;
  cycleG: number;
  paradigmWacc: number;
  paradigmG: number;
  currency: string;
  unitFlow: string;
  unitShares: string;
  unitPerShare: string;
  /** 证据记录用的每股单位（如 "CNY/share"），适配器拼接，组件零拼装。 */
  unitPerShareEvidence: string;
  periods: readonly string[];
  /** 全部 canonical 期间的首尾标签（如 "FY2026E–FY2035E"）。 */
  periodLabel: string;
  discountConvention: string;
  /** canonical 实体身份（EvidenceRecord.entityScope / 审计 context.entityId 唯一来源）。 */
  entityId: string;
  entityScope: string;
}

/**
 * WP-27 final（Blocker 4）：预格式化展示串（copy-safe）。组件零算术——
 * 百分比换算（×100）、位数截断与单位拼接全部在适配器投影层完成；
 * 组件只允许不改标度的展示格式化（如 toFixed）。
 */
export interface CxmtWorkbenchDisplay {
  capitalStructure: {
    netDebt: string;
    shares: string;
    currentPrice: string;
    currencyAndUnits: string;
    discountConvention: string;
    periods: string;
  };
  /** 逐期间 FCFF/PV 表头（单位串来自 context，组件不自嵌单位常量）。 */
  series: {
    periodHeader: string;
    cycleFcffHeader: string;
    cyclePvHeader: string;
    paradigmFcffHeader: string;
    paradigmPvHeader: string;
  };
  cycle: CxmtPathDisplay;
  paradigm: CxmtPathDisplay;
  band: { lower: string; upper: string; rule: string };
}

export interface CxmtPathDisplay {
  perShare: string;
  enterpriseValue: string;
  equityValue: string;
  terminalShareOfEv: string;
  wacc: string;
  g: string;
}

/** durable 溯源 sourceReference（派生自不可变 provenance，无公式）。 */
export interface CxmtSourceReference {
  id: string;
  title: string;
  locator: string;
  checksum: string;
  accessScope: "private-release";
  /** 提取脚本元数据（嵌套，直接转录 provenance，不重算）。 */
  extraction: {
    script: string;
    version: string;
  };
  /** canonical 位置与 fixture schema（嵌套，直接转录 provenance）。 */
  canonical: {
    location: string;
    fixtureKind: string;
    schema: string;
  };
}

/** 引擎结果 + 适配器加性扩展（引擎字段逐字节不变）。 */
export interface CxmtWorkbenchResult extends CxmtResult {
  workbenchContext: CxmtWorkbenchContext;
  workbenchDisplay: CxmtWorkbenchDisplay;
  sources: readonly CxmtSourceReference[];
  workbenchKnownLimits: readonly string[];
}

/** 通用陈旧锚点排除说明（不含任何历史数值）。 */
const STALE_ANCHORS_EXCLUDED_NOTE =
  "Historical formula-version anchors are excluded from this workbench view.";

function isStaleAnchorLimit(limit: string): boolean {
  return CXMT_FORBIDDEN_STALE_ANCHORS.some((a) => limit.includes(String(a)));
}

/** workbench 安全限制投影：排除含历史数值锚点的条目，附通用排除说明。 */
export function cxmtWorkbenchKnownLimits(knownLimits: readonly string[]): readonly string[] {
  return Object.freeze([
    ...knownLimits.filter((l) => !isStaleAnchorLimit(l)),
    STALE_ANCHORS_EXCLUDED_NOTE,
  ]);
}

/**
 * provenance（不可变）→ durable sourceReferences（fresh 深冻结副本，无公式）。
 * WP-27 final（Blocker 5）：每次调用返回全新数组，数组与每个 source 对象
 * （含其嵌套元数据字段）均 Object.freeze——运行之间不可互相污染，共享
 * durable 派生（withDerivedAuditMetadata 读取 envelope.sources）照常可读。
 */
export function cxmtSourceReferences(): readonly CxmtSourceReference[] {
  return Object.freeze(
    CXMT_PROVENANCE.sourceFiles.map((f): CxmtSourceReference =>
      Object.freeze({
        id: f.file,
        title: f.file,
        locator: `${CXMT_PROVENANCE.canonicalLocation}${f.file} (sha256 ${f.sha256.slice(0, 16)}…)`,
        checksum: `sha256:${f.sha256}`,
        accessScope: "private-release" as const,
        extraction: Object.freeze({
          script: CXMT_PROVENANCE.extractionScript,
          version: CXMT_PROVENANCE.extractionVersion,
        }),
        canonical: Object.freeze({
          location: CXMT_PROVENANCE.canonicalLocation,
          fixtureKind: CXMT_PROVENANCE.fixture_kind,
          schema: CXMT_PROVENANCE.schema,
        }),
      }),
    ),
  );
}

/** 生效输入/单位/期间/折现惯例回显（frozen；数组为 fresh 副本）。 */
export function cxmtWorkbenchContext(
  nested: ReturnType<typeof cxCopyDefaultInputs>,
): CxmtWorkbenchContext {
  return Object.freeze({
    effectiveInput: Object.freeze({
      netDebt: nested.shared.netDebt,
      shares: nested.shared.shares,
      currentPrice: nested.shared.currentPrice ?? 0,
    }),
    cycleWacc: nested.cycle.wacc,
    cycleG: nested.cycle.g,
    paradigmWacc: nested.paradigm.wacc,
    paradigmG: nested.paradigm.g,
    currency: CXMT_CANONICAL_UNITS.currency,
    unitFlow: CXMT_CANONICAL_UNITS.unit_flow,
    unitShares: CXMT_CANONICAL_UNITS.unit_shares,
    unitPerShare: CXMT_CANONICAL_UNITS.unit_per_share,
    unitPerShareEvidence: `${CXMT_CANONICAL_UNITS.currency}/share`,
    periods: Object.freeze([...nested.periods]),
    periodLabel: `${nested.periods[0]}–${nested.periods[nested.periods.length - 1]}`,
    discountConvention: nested.discount_convention,
    entityId: "cxmt-double-band",
    entityScope: "cxmt",
  });
}

const disp2 = (n: number): string => (Number.isFinite(n) ? n.toFixed(2) : "—");
const disp3 = (n: number): string => (Number.isFinite(n) ? n.toFixed(3) : "—");
const dispPct = (n: number): string => (Number.isFinite(n) ? `${(n * 100).toFixed(2)}%` : "—");

/** 预格式化展示串（Blocker 4）：换算/拼接只在适配器，组件零算术渲染。 */
export function cxmtWorkbenchDisplay(
  result: CxmtResult,
  context: CxmtWorkbenchContext,
): CxmtWorkbenchDisplay {
  const path = (
    perShare: number, ev: number, equity: number, terminal: number, wacc: number, g: number,
  ): CxmtPathDisplay => ({
    perShare: `${disp3(perShare)} ${context.unitPerShare}`,
    enterpriseValue: `${disp2(ev)} ${context.unitFlow}`,
    equityValue: `${disp2(equity)} ${context.unitFlow}`,
    terminalShareOfEv: dispPct(terminal),
    wacc: dispPct(wacc),
    g: dispPct(g),
  });
  return Object.freeze({
    capitalStructure: Object.freeze({
      netDebt: `${disp2(context.effectiveInput.netDebt)} ${context.unitFlow}`,
      shares: `${disp2(context.effectiveInput.shares)} ${context.unitShares}`,
      currentPrice: `${disp2(context.effectiveInput.currentPrice)} ${context.unitPerShare}`,
      currencyAndUnits: `${context.currency} · ${context.unitFlow} / ${context.unitPerShare}`,
      discountConvention: `${context.discountConvention}（终值按第 n 期）`,
      periods: context.periods.join("、"),
    }),
    series: Object.freeze({
      periodHeader: "期间",
      cycleFcffHeader: `周期路径 FCFF（${context.unitFlow}）`,
      cyclePvHeader: `周期路径 PV（${context.unitFlow}）`,
      paradigmFcffHeader: `范式路径 FCFF（${context.unitFlow}）`,
      paradigmPvHeader: `范式路径 PV（${context.unitFlow}）`,
    }),
    cycle: Object.freeze(path(
      result.outputs.cyclePerShare, result.outputs.cycleEnterpriseValue,
      result.outputs.cycleEquityValue, result.outputs.cycleTerminalShareOfEv,
      context.cycleWacc, context.cycleG,
    )),
    paradigm: Object.freeze(path(
      result.outputs.paradigmPerShare, result.outputs.paradigmEnterpriseValue,
      result.outputs.paradigmEquityValue, result.outputs.paradigmTerminalShareOfEv,
      context.paradigmWacc, context.paradigmG,
    )),
    band: Object.freeze({
      lower: `${disp3(result.confirmedBand.lower)} ${context.unitPerShare}`,
      upper: `${disp3(result.confirmedBand.upper)} ${context.unitPerShare}`,
      rule: result.confirmedBand.rule,
    }),
  });
}

/** 已声明扁平 key 集合（唯一允许出现在引擎输入里的 key）。 */
const KNOWN_KEYS = new Set<string>([
  "shared_netDebt",
  "shared_shares",
  "shared_currentPrice",
  "cycle_wacc",
  "cycle_g",
  "cycle_fcffScale",
  "cycle_terminalNormalizedFcff",
  "paradigm_wacc",
  "paradigm_g",
  "paradigm_revenueScale",
]);

/**
 * 失败关闭校验：未知 key / 显式提供的非有限值或错误类型 → 收集违规并抛
 * CxmtAdapterError；缺失 key 合法（由调用侧回落 canonical 默认值）。
 *
 * WP-27 final（Blocker 3）：以 hasOwnProperty 区分「键缺席」与「键显式
 * 存在」。缺席的已声明 key 允许回落默认值；任何显式存在的 undefined /
 * null / string / boolean / NaN / Infinity 数值字段一律拒绝（fail-closed）。
 */
function assertAdapterInputs(inputs: Inputs): void {
  const errors: CxmtAdapterViolation[] = [];
  const record = inputs as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!KNOWN_KEYS.has(key)) {
      errors.push({ code: "UNKNOWN_INPUT_KEY", path: key, message: "未知字段（含跨模型数据）不进入引擎输入" });
    }
  }
  for (const key of KNOWN_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue; // 缺席 → 默认值
    const value = record[key];
    if (value === undefined || value === null
      || typeof value !== "number" || !Number.isFinite(value)) {
      errors.push({
        code: "NON_FINITE_OR_WRONG_TYPE",
        path: key,
        message: `必须为有限数值（显式提供了 ${value === undefined ? "undefined" : value === null ? "null" : typeof value === "number" ? String(value) : typeof value}）`,
      });
    }
  }
  if (errors.length > 0) throw new CxmtAdapterError(errors);
}

/** 有限数值：仅缺省（undefined）回落 canonical 默认值。 */
function fin(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** 扁平可编辑字段 → canonical 嵌套输入（fresh deep copy；先经失败关闭校验）。 */
export function cxmtProjectInputs(inputs: Inputs): ReturnType<typeof cxCopyDefaultInputs> {
  assertAdapterInputs(inputs);
  const nested = cxCopyDefaultInputs();
  // 共享资本结构（身份层；折现输入路径本地，不在 shared）。
  nested.shared.netDebt = fin(inputs.shared_netDebt, d.shared.netDebt);
  nested.shared.shares = fin(inputs.shared_shares, d.shared.shares);
  nested.shared.currentPrice = fin(inputs.shared_currentPrice, d.shared.currentPrice ?? 0);
  // 周期路径（DCF_Valuation 行系）。
  nested.cycle.wacc = fin(inputs.cycle_wacc, d.cycle.wacc);
  nested.cycle.g = fin(inputs.cycle_g, d.cycle.g);
  nested.cycle.fcffScale = fin(inputs.cycle_fcffScale, d.cycle.fcffScale ?? 1);
  nested.cycle.terminalNormalizedFcff = fin(inputs.cycle_terminalNormalizedFcff, d.cycle.terminalNormalizedFcff);
  // 范式路径（Paradigm_Band 行系）：显式命名收入缩放，只作用于范式收入行系。
  nested.paradigm.wacc = fin(inputs.paradigm_wacc, d.paradigm.wacc);
  nested.paradigm.g = fin(inputs.paradigm_g, d.paradigm.g);
  const revenueScale = fin(inputs.paradigm_revenueScale, 1);
  if (revenueScale !== 1) {
    nested.paradigm.revenue = nested.paradigm.revenue.map((v) => v * revenueScale);
  }
  return nested;
}

/**
 * 跨字段业务约束（规格 §9.3；经 lib/engine/cross-field.ts 分发，legacy
 * compute 与 durable prepareRun 共用）：路径本地 WACC>g ×2 与 shares>0。
 */
export interface CxmtCrossFieldViolation {
  key: string;
  code: "WACC_NOT_GREATER_THAN_G" | "SHARES_NOT_POSITIVE";
  message: string;
}

export function crossValidateCxmtInputs(inputs: Inputs): CxmtCrossFieldViolation[] {
  const errors: CxmtCrossFieldViolation[] = [];
  // 缺省 key 回落字段默认值（与 blth 同一语义：空输入 {} 等价 canonical 默认向量）。
  const num = (k: string): number => {
    const v = (inputs as Record<string, unknown>)[k] ?? FIELD_DEFAULTS.get(k);
    return typeof v === "number" && Number.isFinite(v) ? v : Number.NaN;
  };
  for (const path of ["cycle", "paradigm"] as const) {
    const wacc = num(`${path}_wacc`);
    const g = num(`${path}_g`);
    if (!Number.isFinite(wacc) || !Number.isFinite(g) || wacc <= g) {
      errors.push({
        key: `${path}_wacc`,
        code: "WACC_NOT_GREATER_THAN_G",
        message: `${path}_wacc: 路径本地 WACC 必须大于永续增长率 g（wacc=${wacc}, g=${g}）`,
      });
    }
  }
  const shares = num("shared_shares");
  if (!Number.isFinite(shares) || shares <= 0) {
    errors.push({
      key: "shared_shares",
      code: "SHARES_NOT_POSITIVE",
      message: `shared_shares: 总股本必须为正数（shares=${shares}）`,
    });
  }
  return errors;
}

const inputs: InputField[] = [
  // 共享资本结构（两条路径共用）；单位串一律取 canonical 常量，不自嵌字面量。
  { key: "shared_netDebt", label: "净负债", type: "number", unit: CXMT_CANONICAL_UNITS.unit_flow, default: d.shared.netDebt, group: "共享资本结构", help: "EV→股权价值的净负债扣减（两条路径共用）", min: -100000, max: 100000 },
  // WP-27 final（Blocker 2）：不设单字段 min——shared_shares ≤ 0 必须穿过
  // 单字段 schema，由跨字段分发（crossValidateCxmtInputs）统一返回稳定
  // code SHARES_NOT_POSITIVE（legacy compute 与 durable prepareRun 同一语义）。
  { key: "shared_shares", label: "总股本", type: "number", unit: CXMT_CANONICAL_UNITS.unit_shares, default: d.shared.shares, group: "共享资本结构", max: 100000 },
  { key: "shared_currentPrice", label: "现价", type: "number", unit: CXMT_CANONICAL_UNITS.unit_per_share, default: d.shared.currentPrice ?? 0, group: "共享资本结构", min: 0, max: 1000000 },

  // 周期路径（DCF_Valuation 行系）
  { key: "cycle_wacc", label: "周期路径 WACC", type: "percent", default: d.cycle.wacc, group: "周期路径（DCF_Valuation）", help: "本路径必填折现率；路径本地，无跨路径回落", min: 0.001, max: 0.5 },
  { key: "cycle_g", label: "周期路径永续增长 g", type: "percent", default: d.cycle.g, group: "周期路径（DCF_Valuation）", min: 0, max: 0.45 },
  { key: "cycle_fcffScale", label: "周期 FCFF 缩放", type: "number", unit: "x", default: d.cycle.fcffScale ?? 1, group: "周期路径（DCF_Valuation）", help: "同时缩放显式 FCFF 序列与归一化终值 FCFF", min: 0, max: 10 },
  { key: "cycle_terminalNormalizedFcff", label: "归一化终值 FCFF", type: "number", unit: CXMT_CANONICAL_UNITS.unit_flow, default: d.cycle.terminalNormalizedFcff, group: "周期路径（DCF_Valuation）", min: -100000, max: 1000000 },

  // 范式路径（Paradigm_Band 行系）
  { key: "paradigm_wacc", label: "范式路径 WACC", type: "percent", default: d.paradigm.wacc, group: "范式路径（Paradigm_Band）", help: "本路径必填折现率；路径本地，无跨路径回落", min: 0.001, max: 0.5 },
  { key: "paradigm_g", label: "范式路径永续增长 g", type: "percent", default: d.paradigm.g, group: "范式路径（Paradigm_Band）", min: 0, max: 0.45 },
  { key: "paradigm_revenueScale", label: "范式收入缩放", type: "number", unit: "x", default: 1, group: "范式路径（Paradigm_Band）", help: "显式命名的范式收入行系整体缩放；不作用于周期路径", min: 0, max: 10 },
];

/** 跨字段校验的缺省回落表（字段 default；空输入等价 canonical 默认向量）。 */
const FIELD_DEFAULTS = new Map<string, number | string>(inputs.map((f) => [f.key, f.default as number]));

const outputs: OutputSpec[] = [
  { key: "cyclePerShare", label: "周期路径每股价值", format: "currency", emphasis: true },
  { key: "paradigmPerShare", label: "范式路径每股价值", format: "currency", emphasis: true },
  { key: "bandLower", label: "区间下限（ordered-envelope-v1）", format: "currency", emphasis: true },
  { key: "bandUpper", label: "区间上限（ordered-envelope-v1）", format: "currency", emphasis: true },
  { key: "cycleEnterpriseValue", label: "周期路径 EV", format: "currency" },
  { key: "cycleEquityValue", label: "周期路径股权价值", format: "currency" },
  { key: "paradigmEnterpriseValue", label: "范式路径 EV", format: "currency" },
  { key: "paradigmEquityValue", label: "范式路径股权价值", format: "currency" },
  { key: "cycleTerminalShareOfEv", label: "周期路径终值占 EV", format: "pct" },
  { key: "paradigmTerminalShareOfEv", label: "范式路径终值占 EV", format: "pct" },
];

/** 工作台 compute：投影 → 引擎主入口 → 加性扩展（公式只在引擎，适配器零重算）。 */
export function computeCxmtWorkbench(inputs: Inputs): CxmtWorkbenchResult {
  const nested = cxmtProjectInputs(inputs);
  const result = computeCxmtDoubleBand(nested);
  const workbenchContext = cxmtWorkbenchContext(nested);
  return Object.assign(result, {
    workbenchContext,
    workbenchDisplay: cxmtWorkbenchDisplay(result, workbenchContext),
    sources: cxmtSourceReferences(),
    workbenchKnownLimits: cxmtWorkbenchKnownLimits(result.knownLimits),
  });
}

export const cxmtDoubleBand: ModelDefinition = {
  id: "cxmt-double-band",
  name: "长鑫存储 双区间估值（CXMT V7.4）",
  currency: CXMT_CANONICAL_UNITS.currency,
  description:
    `cxmt-double-band 双路径 DCF：周期路径（DCF_Valuation 显式 FCFF + Gordon 终值）与范式路径（Paradigm_Band 收入驱动自建 FCFF + 终值毛利率调整 + 少数股东扣减）严格独立，各自持有路径本地 WACC/g；汇总层只做 ordered-envelope-v1 排序包络，禁止隐藏加权平均。金额单位：${CXMT_CANONICAL_UNITS.unit_flow}（${CXMT_CANONICAL_UNITS.currency}），每股价值：${CXMT_CANONICAL_UNITS.unit_per_share}。`,
  inputs,
  outputs,
  compute: computeCxmtWorkbench,
};
