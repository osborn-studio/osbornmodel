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

/** workbench 渲染上下文回显：UI 只渲染，不推导（frozen / copy-safe）。 */
export interface CxmtWorkbenchContext {
  effectiveInput: {
    netDebt: number;
    shares: number;
    currentPrice: number;
  };
  currency: string;
  unitFlow: string;
  unitShares: string;
  unitPerShare: string;
  periods: readonly string[];
  discountConvention: string;
}

/** durable 溯源 sourceReference（派生自不可变 provenance，无公式）。 */
export interface CxmtSourceReference {
  id: string;
  title: string;
  locator: string;
  checksum: string;
  accessScope: "private-release";
  extractionScript: string;
  extractionVersion: string;
}

/** 引擎结果 + 适配器加性扩展（引擎字段逐字节不变）。 */
export interface CxmtWorkbenchResult extends CxmtResult {
  workbenchContext: CxmtWorkbenchContext;
  sources: CxmtSourceReference[];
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

/** provenance（不可变）→ durable sourceReferences（fresh 副本，无公式）。 */
export function cxmtSourceReferences(): CxmtSourceReference[] {
  return CXMT_PROVENANCE.sourceFiles.map((f) => ({
    id: f.file,
    title: f.file,
    locator: `${CXMT_PROVENANCE.canonicalLocation}${f.file} (sha256 ${f.sha256.slice(0, 16)}…)`,
    checksum: `sha256:${f.sha256}`,
    accessScope: "private-release" as const,
    extractionScript: CXMT_PROVENANCE.extractionScript,
    extractionVersion: CXMT_PROVENANCE.extractionVersion,
  }));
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
    currency: CXMT_CANONICAL_UNITS.currency,
    unitFlow: CXMT_CANONICAL_UNITS.unit_flow,
    unitShares: CXMT_CANONICAL_UNITS.unit_shares,
    unitPerShare: CXMT_CANONICAL_UNITS.unit_per_share,
    periods: Object.freeze([...nested.periods]),
    discountConvention: nested.discount_convention,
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
 */
function assertAdapterInputs(inputs: Inputs): void {
  const errors: CxmtAdapterViolation[] = [];
  for (const [key, value] of Object.entries(inputs)) {
    if (!KNOWN_KEYS.has(key)) {
      errors.push({ code: "UNKNOWN_INPUT_KEY", path: key, message: "未知字段（含跨模型数据）不进入引擎输入" });
      continue;
    }
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      errors.push({ code: "NON_FINITE_OR_WRONG_TYPE", path: key, message: `必须是有限数值（收到 ${typeof value === "number" ? String(value) : typeof value}）` });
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
  // 共享资本结构（两条路径共用）
  { key: "shared_netDebt", label: "净负债", type: "number", unit: "亿元", default: d.shared.netDebt, group: "共享资本结构", help: "EV→股权价值的净负债扣减（两条路径共用）", min: -100000, max: 100000 },
  { key: "shared_shares", label: "总股本", type: "number", unit: "亿股", default: d.shared.shares, group: "共享资本结构", min: 0.0001, max: 100000 },
  { key: "shared_currentPrice", label: "现价", type: "number", unit: "元/股", default: d.shared.currentPrice ?? 0, group: "共享资本结构", min: 0, max: 1000000 },

  // 周期路径（DCF_Valuation 行系）
  { key: "cycle_wacc", label: "周期路径 WACC", type: "percent", default: d.cycle.wacc, group: "周期路径（DCF_Valuation）", help: "本路径必填折现率；路径本地，无跨路径回落", min: 0.001, max: 0.5 },
  { key: "cycle_g", label: "周期路径永续增长 g", type: "percent", default: d.cycle.g, group: "周期路径（DCF_Valuation）", min: 0, max: 0.45 },
  { key: "cycle_fcffScale", label: "周期 FCFF 缩放", type: "number", unit: "x", default: d.cycle.fcffScale ?? 1, group: "周期路径（DCF_Valuation）", help: "同时缩放显式 FCFF 序列与归一化终值 FCFF", min: 0, max: 10 },
  { key: "cycle_terminalNormalizedFcff", label: "归一化终值 FCFF", type: "number", unit: "亿元", default: d.cycle.terminalNormalizedFcff, group: "周期路径（DCF_Valuation）", min: -100000, max: 1000000 },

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
  return Object.assign(result, {
    workbenchContext: cxmtWorkbenchContext(nested),
    sources: cxmtSourceReferences(),
    workbenchKnownLimits: cxmtWorkbenchKnownLimits(result.knownLimits),
  });
}

export const cxmtDoubleBand: ModelDefinition = {
  id: "cxmt-double-band",
  name: "长鑫存储 双区间估值（CXMT V7.4）",
  currency: "CNY",
  description:
    "cxmt-double-band 双路径 DCF：周期路径（DCF_Valuation 显式 FCFF + Gordon 终值）与范式路径（Paradigm_Band 收入驱动自建 FCFF + 终值毛利率调整 + 少数股东扣减）严格独立，各自持有路径本地 WACC/g；汇总层只做 ordered-envelope-v1 排序包络，禁止隐藏加权平均。金额单位：亿元（CNY），每股价值：元/股。",
  inputs,
  outputs,
  compute: computeCxmtWorkbench,
};
