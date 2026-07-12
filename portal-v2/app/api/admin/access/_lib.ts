// admin/access 路由共享工具（非路由文件：App Router 只把 route.ts/page.tsx 当路由）。
// 统一：assertSkill('access.manage') 守卫 + PolicyError→Response 映射 + 相关性 ID。
import { assertSkill, accessErrorResponse, type AccessUser } from "@/lib/auth-server";
import { PolicyError, type Actor } from "@/lib/access/policy-service";

export interface Guarded {
  user: AccessUser;
  actor: Actor;
  correlationId: string;
}

/**
 * 守卫：要求 skill:access.manage。返回 null 表示已被 assertSkill 拒绝（401/403），
 * 调用方直接 return 该 Response；否则返回 {user, actor, correlationId}。
 */
export async function guardAccessManage(request: Request): Promise<Guarded | Response> {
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
