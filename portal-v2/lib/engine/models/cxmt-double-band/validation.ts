/**
 * WP-25 fail-closed 输入校验（规格 §8.4）。
 *
 * 收集全部违规一次性返回（不短路）；compute 在任何违规存在时拒绝计算。
 * 拒绝一切未知顶层/命名空间键（含 BLTH 跨技能注入、shared.wacc/shared.g
 * 等已废除的共享折现输入）、非 number 类型或非有限值（Symbol/BigInt/
 * 数字字符串/布尔/NaN/Infinity 一律结构化 NON_FINITE，不做任何隐式转换、
 * 不抛未类型化错误）、期数不一致序列、期间标签与 canonical 序列不逐项
 * 相等、shares≤0、任一路径 WACC≤g、WACC 越界 (0,0.5]、毛利率/税率/
 * 少数股东权益比例越界、币种/单位错配。折现输入必须逐路径自带有限值，
 * 不存在任何跨路径或 shared 回落。
 */
import {
  CXMT_ALLOWED_CYCLE_KEYS,
  CXMT_ALLOWED_PARADIGM_KEYS,
  CXMT_ALLOWED_SHARED_KEYS,
  CXMT_ALLOWED_TOP_KEYS,
  CXMT_CANONICAL_PERIODS,
  CXMT_CANONICAL_UNITS,
  type CxmtValidationError,
} from "./definition";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function checkUnknownKeys(obj: Record<string, unknown>, allowed: readonly string[], basePath: string, errors: CxmtValidationError[]) {
  const known = new Set<string>(allowed);
  const unknown = Object.keys(obj).filter((k) => !known.has(k));
  if (unknown.length) {
    errors.push({
      code: "UNKNOWN_INPUT_KEY",
      path: basePath,
      message: `unknown keys at ${basePath} (cross-skill injection rejected): ${unknown.join(", ")}`,
    });
  }
}

/**
 * 只接受 typeof === "number" 且有限的值；不做 Number()/隐式转换，
 * 因此 Symbol/BigInt（转换会抛错）、数字字符串、布尔都被结构化拒绝。
 */
function finite(value: unknown, path: string, errors: CxmtValidationError[]): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push({
      code: "NON_FINITE",
      path,
      message: `${path} must be a finite number (got ${typeof value})`,
    });
    return NaN;
  }
  return value;
}

/** 可选数值字段：仅当存在时才做有限校验（undefined 合法，null 不合法）。 */
function finiteOptional(value: unknown, path: string, errors: CxmtValidationError[]): void {
  if (value !== undefined) finite(value, path, errors);
}

function checkFiniteSequence(
  value: unknown,
  path: string,
  expectedLength: number,
  errors: CxmtValidationError[],
): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push({ code: "NON_FINITE", path, message: `${path} must be a non-empty array` });
    return [];
  }
  const seq = value.map((v, i) => finite(v, `${path}[${i}]`, errors));
  if (value.length !== expectedLength) {
    errors.push({
      code: "SEQUENCE_LENGTH_MISMATCH",
      path,
      message: `${path} has ${value.length} entries, expected ${expectedLength} (must match periods)`,
    });
  }
  return seq;
}

function checkRange(n: number, path: string, min: number, max: number, errors: CxmtValidationError[]) {
  if (Number.isNaN(n)) return;
  if (n < min || n > max) {
    errors.push({ code: "RATIO_OUT_OF_RANGE", path, message: `${path}=${n} outside [${min}, ${max}]` });
  }
}

function checkDiscount(wacc: number, g: number, pathLabel: string, errors: CxmtValidationError[]) {
  if (Number.isNaN(wacc) || Number.isNaN(g)) return;
  if (!(wacc > g)) {
    errors.push({
      code: "WACC_NOT_GREATER_THAN_G",
      path: `${pathLabel}.wacc`,
      message: `${pathLabel} path: WACC must be greater than terminal growth (wacc=${wacc}, g=${g})`,
    });
  }
  if (wacc <= 0 || wacc > 0.5) {
    errors.push({
      code: "WACC_OUT_OF_RANGE",
      path: `${pathLabel}.wacc`,
      message: `${pathLabel} path: WACC=${wacc} outside (0, 0.5]`,
    });
  }
}

/** 返回全部违规；空数组 = 通过。只读校验，不改调用方对象。 */
export function validateCxmtInputs(raw: unknown): CxmtValidationError[] {
  const errors: CxmtValidationError[] = [];
  if (!isPlainObject(raw)) {
    return [{ code: "INPUT_NOT_OBJECT", path: "inputs", message: "inputs must be an object" }];
  }
  checkUnknownKeys(raw, CXMT_ALLOWED_TOP_KEYS, "inputs", errors);

  const top = raw as unknown as Record<string, unknown>;

  for (const [key, expected] of [
    ["currency", CXMT_CANONICAL_UNITS.currency],
    ["unit_flow", CXMT_CANONICAL_UNITS.unit_flow],
    ["unit_shares", CXMT_CANONICAL_UNITS.unit_shares],
    ["unit_per_share", CXMT_CANONICAL_UNITS.unit_per_share],
    ["discount_convention", CXMT_CANONICAL_UNITS.discount_convention],
  ] as const) {
    if (top[key] !== expected) {
      errors.push({
        code: "UNIT_MISMATCH",
        path: key,
        message: `${key} must be "${expected}" (got ${JSON.stringify(top[key])})`,
      });
    }
  }

  // 期间标签身份绑定：必须与 canonical FY2026E..FY2035E 逐项、按序全等；
  // 等长的任意其它标签（如 BAD-*）同样拒绝。
  if (
    !Array.isArray(top.periods) ||
    top.periods.length !== CXMT_CANONICAL_PERIODS.length ||
    top.periods.some((p, i) => p !== CXMT_CANONICAL_PERIODS[i])
  ) {
    errors.push({
      code: "PERIOD_MISMATCH",
      path: "periods",
      message: `periods must be exactly [${CXMT_CANONICAL_PERIODS.join(", ")}] in order (identity-bound, not length-bound)`,
    });
    return errors; // 后续序列长度校验依赖 periods，提前失败
  }
  const n = CXMT_CANONICAL_PERIODS.length;

  const sharedRaw = isPlainObject(top.shared) ? top.shared : {};
  checkUnknownKeys(sharedRaw, CXMT_ALLOWED_SHARED_KEYS, "shared", errors);
  const shares = finite(sharedRaw.shares, "shared.shares", errors);
  if (!Number.isNaN(shares) && shares <= 0) {
    errors.push({ code: "SHARES_NOT_POSITIVE", path: "shared.shares", message: `shared.shares=${shares} must be positive` });
  }
  finite(sharedRaw.netDebt, "shared.netDebt", errors);
  finiteOptional(sharedRaw.currentPrice, "shared.currentPrice", errors);

  const cycleRaw = isPlainObject(top.cycle) ? top.cycle : {};
  checkUnknownKeys(cycleRaw, CXMT_ALLOWED_CYCLE_KEYS, "cycle", errors);
  checkFiniteSequence(cycleRaw.fcff, "cycle.fcff", n, errors);
  finite(cycleRaw.terminalNormalizedFcff, "cycle.terminalNormalizedFcff", errors);
  const cycleScale = finite(cycleRaw.fcffScale ?? 1, "cycle.fcffScale", errors);
  if (!Number.isNaN(cycleScale) && cycleScale <= 0) {
    errors.push({ code: "RATIO_OUT_OF_RANGE", path: "cycle.fcffScale", message: `cycle.fcffScale=${cycleScale} must be > 0` });
  }
  const cycleWacc = finite(cycleRaw.wacc, "cycle.wacc", errors);
  const cycleG = finite(cycleRaw.g, "cycle.g", errors);
  checkDiscount(cycleWacc, cycleG, "cycle", errors);

  const paradigmRaw = isPlainObject(top.paradigm) ? top.paradigm : {};
  checkUnknownKeys(paradigmRaw, CXMT_ALLOWED_PARADIGM_KEYS, "paradigm", errors);
  checkFiniteSequence(paradigmRaw.revenue, "paradigm.revenue", n, errors);
  const margins = checkFiniteSequence(paradigmRaw.grossMargin, "paradigm.grossMargin", n, errors);
  margins.forEach((m, i) => checkRange(m, `paradigm.grossMargin[${i}]`, 0, 0.95, errors));
  const tax = checkFiniteSequence(paradigmRaw.tax, "paradigm.tax", n, errors);
  tax.forEach((t, i) => checkRange(t, `paradigm.tax[${i}]`, 0, 0.6, errors));
  checkFiniteSequence(paradigmRaw.da, "paradigm.da", n, errors);
  checkFiniteSequence(paradigmRaw.capex, "paradigm.capex", n, errors);
  const opex = finite(paradigmRaw.opexRatio, "paradigm.opexRatio", errors);
  checkRange(opex, "paradigm.opexRatio", 0, 1, errors);
  const wcRatio = finite(paradigmRaw.wcRatio, "paradigm.wcRatio", errors);
  checkRange(wcRatio, "paradigm.wcRatio", -1, 1, errors);
  const terminalGm = finite(paradigmRaw.terminalGrossMargin, "paradigm.terminalGrossMargin", errors);
  checkRange(terminalGm, "paradigm.terminalGrossMargin", 0, 0.95, errors);
  const minority = finite(paradigmRaw.minorityInterestRatio, "paradigm.minorityInterestRatio", errors);
  if (!Number.isNaN(minority) && (minority < 0 || minority >= 1)) {
    errors.push({
      code: "RATIO_OUT_OF_RANGE",
      path: "paradigm.minorityInterestRatio",
      message: `paradigm.minorityInterestRatio=${minority} outside [0, 1)`,
    });
  }
  const paradigmWacc = finite(paradigmRaw.wacc, "paradigm.wacc", errors);
  const paradigmG = finite(paradigmRaw.g, "paradigm.g", errors);
  checkDiscount(paradigmWacc, paradigmG, "paradigm", errors);

  return errors;
}
