// admin/access 路由共享工具（非路由文件：App Router 只把 route.ts/page.tsx 当路由）。
// 统一：assertSkill('access.manage') 守卫 + PolicyError→Response 映射 + 相关性 ID。
import { assertSkill, accessErrorResponse, type AccessUser } from "@/lib/auth-server";
import { PolicyError, type Actor } from "@/lib/access/policy-service";
import { accessAdminEnabled } from "@/lib/access/feature-flags";
import { genericMessage, redact, logDiagnostic } from "@/lib/access/error-diagnostics";

export interface Guarded {
  user: AccessUser;
  actor: Actor;
  correlationId: string;
}

/** 功能开关关闭时的统一 503（fail-closed，item 7）。 */
export function adminDisabledResponse(): Response {
  return Response.json({ error: "访问管理暂未启用", code: "ACCESS_ADMIN_DISABLED" }, { status: 503 });
}

/**
 * 守卫（fail-closed）：先看 ACCESS_ADMIN_ENABLED，关闭 ⇒ 503 ACCESS_ADMIN_DISABLED（先于任何
 * policy-service 调用、甚至先于 assertSkill——生产未启用前，admin 也不可用）；启用后再要求
 * skill:access.manage。返回 Response 表示已被拒绝（503/401/403），调用方直接 return。
 */
export async function guardAccessManage(request: Request): Promise<Guarded | Response> {
  if (!accessAdminEnabled()) return adminDisabledResponse();
  let user: AccessUser;
  try {
    user = await assertSkill("access.manage");
  } catch (e) {
    const r = accessErrorResponse(e);
    if (r) return r;
    throw e;
  }
  const correlationId = request.headers.get("x-correlation-id") || cryptoRandomId();
  return { user, actor: { userId: user.id, role: user.role }, correlationId };
}

/** 请求参数错误的统一 400（typed，含 correlation_id）。 */
export function invalidRequest(correlationId: string, message: string): Response {
  return Response.json({ code: "INVALID_REQUEST", message, correlation_id: correlationId }, { status: 400 });
}

// 外部响应只暴露稳定、脱敏的 {code, message, correlation_id}（owner N2）：message 恒由 code 决定，
// PolicyError.message / .diagnostic / .causes 绝不进响应体；原始 cause 仅经脱敏后写诊断日志。
export function policyErrorResponse(e: unknown, correlationId: string): Response | null {
  if (e instanceof PolicyError) {
    if (e.diagnostic) logDiagnostic(correlationId, redact(e.diagnostic));
    return Response.json(
      { code: e.code, message: genericMessage(e.code), correlation_id: correlationId },
      { status: e.status },
    );
  }
  return null;
}

/** 统一 catch：先看 PolicyError，再看 AccessError，否则脱敏诊断 + 通用 500。 */
export function adminErrorResponse(e: unknown, correlationId: string): Response {
  const typed = policyErrorResponse(e, correlationId);
  if (typed) return typed;
  const access = accessErrorResponse(e);
  if (access) return access;
  logDiagnostic(correlationId, redact(e));
  return Response.json({ code: "INTERNAL_ERROR", message: "内部错误", correlation_id: correlationId }, { status: 500 });
}

export async function readJson(request: Request): Promise<any> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function cryptoRandomId(): string {
  try {
    return globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  } catch {
    return Math.random().toString(36).slice(2);
  }
}
