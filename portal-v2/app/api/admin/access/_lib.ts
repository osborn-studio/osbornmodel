// admin/access 路由共享工具（非路由文件：App Router 只把 route.ts/page.tsx 当路由）。
// 统一：assertSkill('access.manage') 守卫 + PolicyError→Response 映射 + 相关性 ID。
import { assertSkill, accessErrorResponse, type AccessUser } from "@/lib/auth-server";
import { PolicyError, type Actor } from "@/lib/access/policy-service";
import { accessAdminEnabled } from "@/lib/access/feature-flags";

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

export function policyErrorResponse(e: unknown): Response | null {
  if (e instanceof PolicyError) {
    return Response.json({ error: e.message, code: e.code }, { status: e.status });
  }
  return null;
}

/** 统一 catch：先看 PolicyError，再看 AccessError，否则 500。 */
export function adminErrorResponse(e: unknown): Response {
  return policyErrorResponse(e) ?? accessErrorResponse(e) ?? Response.json({ error: "内部错误" }, { status: 500 });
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
