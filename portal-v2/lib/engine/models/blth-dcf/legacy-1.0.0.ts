import type { ComputeResult } from "../../types";

/**
 * blth-dcf@1.0.0 冻结结果的 legacy 形状投影（复审修复 Fix-1）。
 *
 * 1.0.0 是已发布的不可变 release：它的 engineArtifactDigest 与历史 run 的
 * outputHash 都是在“无审计层扩展字段”的结果形状上计算的。1.1.0 起结果
 * additive 追加了 checks / structuredWarnings / contributions / sources 并向
 * warnings 追加结构化告警消息；数值输出逐位不变。
 *
 * replay 旧 1.0.0 run 时（lib/runs/history.ts 按存储版本路由），用当前引擎
 * 计算后必须投影回 legacy 形状再比对 outputHash——否则 additive 字段会制造
 * 假 drift。本模块只删除 1.1.0 新增字段，不改任何数值。
 */

/** 1.1.0 起在 ComputeResult 上 additive 追加的审计字段（1.0.0 结果没有）。 */
const WP28_ADDITIVE_KEYS = ["checks", "structuredWarnings", "contributions", "sources"] as const;

/** 结构化告警被 compute 追加进 warnings 的消息（在此剥离，恢复 1.0.0 的 4 条静态 warning）。 */
interface StructuredWarningLike {
  message?: unknown;
}

function isStructuredWarnings(value: unknown): value is StructuredWarningLike[] {
  return Array.isArray(value);
}

export function toLegacyBlth100Result(result: ComputeResult): ComputeResult {
  const legacy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(result)) {
    if ((WP28_ADDITIVE_KEYS as readonly string[]).includes(key)) continue;
    legacy[key] = value;
  }
  const rawStructured = (result as ComputeResult & { structuredWarnings?: unknown }).structuredWarnings;
  const appended = isStructuredWarnings(rawStructured)
    ? rawStructured.map((w) => (typeof w.message === "string" ? w.message : null))
    : [];
  if (Array.isArray(legacy.warnings)) {
    legacy.warnings = (legacy.warnings as string[]).filter(
      (message) => typeof message !== "string" || !appended.includes(message),
    );
  }
  return legacy as unknown as ComputeResult;
}
