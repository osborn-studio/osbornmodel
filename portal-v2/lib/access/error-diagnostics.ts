// 访问系统错误诊断 & 外部响应脱敏（owner N2）。
//
// 原则：
//   1. 外部 HTTP 响应只暴露稳定、typed、非敏感的 {code, message, correlation_id}——message 恒取自
//      下方按 code 的固定映射，绝不回传原始 DB/Supabase 报错、SQL、栈、内部表/约束名或请求体字段。
//   2. 原始 cause 只走服务端受控诊断 sink（logDiagnostic），且先经 redact() 脱敏。
//   3. correlation_id 让「客户端一次失败」可追溯到「一条服务端日志」，而不泄露任何内部细节。

/** 按错误码的通用、非敏感客户端文案。未列出的 code 一律回落到「内部错误」。 */
export const GENERIC_ERROR_MESSAGES: Record<string, string> = {
  INVALID_REQUEST: "请求无效",
  MUTATION_FAILED: "变更失败，请重试",
  AUDIT_WRITE_FAILED: "操作未完成",
  ORPHANED_UNAUDITED_MUTATION: "内部错误",
  PURPOSE_REQUIRED: "查阅需提供用途码",
  ACCESS_ADMIN_DISABLED: "访问管理暂未启用",
  // 策略拒绝：稳定、非敏感（不含 DB 细节/用户数据），统一为一句「不被允许」。
  DENY_ADMIN_TARGET: "该操作不被允许",
  DENY_SELF: "该操作不被允许",
  DENY_ADMIN_TRANSFER: "该操作不被允许",
  DENY_WILDCARD: "该操作不被允许",
  DENY_PRIVILEGED_SKILL_CAP: "该操作不被允许",
  DENY_OWNER_TO_OWNER: "该操作不被允许",
};

export function genericMessage(code: string): string {
  return GENERIC_ERROR_MESSAGES[code] ?? "内部错误";
}

function safeStringify(input: unknown): string {
  if (input == null) return "";
  if (typeof input === "string") return input;
  if (input instanceof Error) return input.stack || `${input.name}: ${input.message}`;
  try {
    return JSON.stringify(input);
  } catch {
    return String(input);
  }
}

/**
 * 服务端日志脱敏：剥离 token/cookie/authorization、邮箱、用户 UUID、DB 连接串、以及
 * token=/key=/secret=/password= 之类键值。返回可安全写入日志的字符串。绝不用于放宽响应体。
 */
export function redact(input: unknown): string {
  let s = safeStringify(input);
  // JWT / 三段式令牌
  s = s.replace(/\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g, "[redacted-token]");
  // 明显的 JWT 前缀（eyJ…）
  s = s.replace(/\beyJ[A-Za-z0-9_-]{3,}/g, "[redacted-token]");
  // key=value 形式的敏感字段
  s = s.replace(
    /\b(authorization|auth|cookie|set-cookie|token|access[_-]?token|refresh[_-]?token|api[_-]?key|secret|service[_-]?role[_-]?key|password|passwd|pwd)\b(\s*[:=]\s*)("?)[^\s"',;)]+\3/gi,
    "$1$2[redacted]",
  );
  // DB / 连接串 URI
  s = s.replace(/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp|https?):\/\/[^\s"']+/gi, "[redacted-uri]");
  // 邮箱
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted-email]");
  // UUID（用户 ID 等）
  s = s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[redacted-id]");
  return s;
}

/**
 * 唯一受控诊断 sink：只输出【已脱敏】内容 + correlation_id。
 * 生产走 console.error（可被日志采集）；这是原始 cause 允许出现的唯一位置（脱敏后）。
 */
export function logDiagnostic(correlationId: string | null | undefined, redactedCause: string): void {
  // 二次保险：即便调用方忘了 redact，这里再脱敏一次。
  console.error(`[access][${correlationId ?? "unknown"}] ${redact(redactedCause)}`);
}
