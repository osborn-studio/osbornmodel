// 服务端鉴权守卫（Supabase）。纯逻辑走 *With(client, ...) 变体便于单测；
// 导出的无参包装在请求作用域内构造真实 supabaseServer() 客户端。
import { supabaseServer } from "./supabase/server";
import { isEntitled, type EntitlementRow } from "./access/entitlements";

export interface AccessUser { id: string; tier: string; role: string }

export class AccessError extends Error {
  constructor(public status: 401 | 403, message: string) { super(message); }
}

// —— 可注入核心（单测用假 client）——
export async function resolveUserWith(client: any): Promise<AccessUser | null> {
  const { data } = await client.auth.getUser();
  const id = data?.user?.id;
  if (!id) return null;
  const { data: profile } = await client.from("profiles").select("tier,role").eq("id", id).single();
  return { id, tier: profile?.tier ?? "free", role: profile?.role ?? "user" };
}

export async function assertEntitledWith(
  client: any, rows: EntitlementRow[], kind: string, id: string,
): Promise<AccessUser> {
  const user = await resolveUserWith(client);
  if (!user) throw new AccessError(401, "未授权，请先登录");
  if (!isEntitled(rows, user.tier, kind, id)) throw new AccessError(403, `该资源需要更高权限（${kind}:${id}）`);
  return user;
}

// —— 请求作用域包装 ——
async function fetchEntitlements(client: any): Promise<EntitlementRow[]> {
  const { data } = await client.from("entitlements").select("tier,resource_kind,resource_id");
  return (data ?? []) as EntitlementRow[];
}

export async function currentUser(): Promise<AccessUser | null> {
  return resolveUserWith(await supabaseServer());
}

export async function requireUser(): Promise<AccessUser> {
  const user = await currentUser();
  if (!user) throw new AccessError(401, "未授权，请先登录");
  return user;
}

export async function assertEntitled(kind: string, id: string): Promise<AccessUser> {
  const client = await supabaseServer();
  return assertEntitledWith(client, await fetchEntitlements(client), kind, id);
}

// —— 过渡别名：让路由可逐个迁移，旧调用点先保持工作 ——
export async function isAuthenticated(): Promise<boolean> {
  return (await currentUser()) !== null;
}
export async function sessionUser(): Promise<string | null> {
  const u = await currentUser();
  return u?.id ?? null;
}

/** 把 AccessError 转成 Response（路由 catch 用）。 */
export function accessErrorResponse(e: unknown): Response | null {
  if (e instanceof AccessError) return Response.json({ error: e.message }, { status: e.status });
  return null;
}
