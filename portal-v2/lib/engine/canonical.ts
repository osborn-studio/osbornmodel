/**
 * JCS-style（RFC 8785 风格）确定性 JSON 序列化。
 *
 * 设计要点（架构 ADR-003）：
 *  - 对象键按 UTF-16 码元升序排序（ECMAScript 默认字符串排序，同 RFC 8785）。
 *  - 数字使用 **原生 `Number.prototype.toString`** 序列化——edge 与 Vitest 均运行在 V8，
 *    我们真正依赖的是 V8 字节一致性（-0→"0"、1e21→"1e+21"、最短可回读表示），
 *    而非从零手写 ryu/RFC 8785 数字算法（后者是著名的 bug 温床）。
 *  - 显式非有限值护栏：NaN / Infinity / -Infinity 一律抛错——既覆盖输入，也覆盖
 *    compute 输出（xirr 不收敛可能产出非有限输出，而 `.finite()` 输入校验从未看到它们）。
 *
 * 该模块无依赖，供 Increment 1（清单摘要）与 Increment 2（运行哈希）共用。
 */

export class CanonicalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CanonicalError";
  }
}

/** 序列化单个数字：非有限即抛错，否则用原生 toString（-0 天然归一为 "0"）。 */
function serializeNumber(n: number): string {
  if (!Number.isFinite(n)) {
    throw new CanonicalError(`non-finite number in canonical JSON: ${String(n)}`);
  }
  // 原生 Number.prototype.toString：V8 字节一致，(-0).toString() === "0"。
  return n.toString();
}

function serialize(value: unknown): string {
  if (value === null) return "null";

  const t = typeof value;
  if (t === "number") return serializeNumber(value as number);
  if (t === "boolean") return (value as boolean) ? "true" : "false";
  // JSON.stringify 对字符串按 JSON 规则做最小转义并原样保留非 ASCII（UTF-8），V8 确定性输出。
  if (t === "string") return JSON.stringify(value);
  if (t === "bigint") {
    throw new CanonicalError("bigint is not representable in canonical JSON");
  }
  if (t === "undefined" || t === "function" || t === "symbol") {
    throw new CanonicalError(`unsupported value type in canonical JSON: ${t}`);
  }

  if (Array.isArray(value)) {
    // 数组保持顺序；元素中的 undefined 序列化为 null（与 JSON.stringify 一致）。
    return "[" + value.map((v) => (v === undefined ? "null" : serialize(v))).join(",") + "]";
  }

  // 普通对象：键按 UTF-16 码元排序，跳过值为 undefined 的键（同 JSON.stringify）。
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const parts: string[] = [];
  for (const key of keys) {
    const v = obj[key];
    if (v === undefined) continue;
    parts.push(JSON.stringify(key) + ":" + serialize(v));
  }
  return "{" + parts.join(",") + "}";
}

/**
 * 返回给定值的 JCS 风格规范化 JSON 字符串。
 * 键序无关：`{a,b}` 与 `{b,a}` 产出同一字符串。
 * 遇到 NaN/Infinity 抛 {@link CanonicalError}。
 */
export function canonicalize(value: unknown): string {
  return serialize(value);
}

/**
 * 显式非有限值护栏，用于成组校验一个数字记录（输入或 compute 输出）。
 * 任何 NaN/Infinity 值都会抛 {@link CanonicalError}，并指明是哪个键。
 */
export function assertAllFinite(
  record: Record<string, unknown>,
  context = "value",
): void {
  for (const [key, v] of Object.entries(record)) {
    if (typeof v === "number" && !Number.isFinite(v)) {
      throw new CanonicalError(`non-finite ${context}: ${key}=${String(v)}`);
    }
  }
}
