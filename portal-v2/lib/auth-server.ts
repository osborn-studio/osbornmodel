// 服务端鉴权守卫（Supabase）。纯逻辑走 *With(client, ...) 变体便于单测；
// 导出的无参包装在请求作用域内构造真实 supabaseServer() 客户端。
// 授权已切换到 grant 引擎（lib/access/authz），旧 tier entitlements 已从请求路径退役。
import { supabaseServer } from "./supabase/server";
import {
  resolveEffectiveAccess,
  resolveModelAccess,
  type AccessGrant,
  type AccessSubject,
  type AccountStatus,
  type CategoryMembership,
  type Role,
} from "./access/authz";

// tier 保留：仍被 lib/access/quota.ts / consume.ts 读取做限流（非授权，checker N3）。
// role 收窄为 admin|owner|null；status 为生命周期（缺失 profile ⇒ pending/deny，checker N4）。
export interface AccessUser { id: string; tier: string; role: Role; status: AccountStatus }

export class AccessError extends Error {
  constructor(public status: 401 | 403, message: string) { super(message); }
}

function toSubject(user: AccessUser): AccessSubject {
  return { userId: user.id, role: user.role, status: user.status };
}

// —— 可注入核心（单测用假 client）——
export async function resolveUserWith(client: any): Promise<AccessUser | null> {
  const { data } = await client.auth.getUser();
  const id = data?.user?.id;
  if (!id) return null;
  const { data: profile } = await client.from("profiles").select("tier,role,status").eq("id", id).single();
  // 缺失 profile 行（触发器竞态/失败）⇒ pending/deny，绝不回落到放行默认值（checker N4）。
  if (!profile) return { id, tier: "free", role: null, status: "pending" };
  return {
    id,
    tier: profile.tier ?? "free",
    role: (profile.role ?? null) as Role,
    status: (profile.status ?? "pending") as AccountStatus,
  };
}

export async function assertEntitledWith(
  client: any,
  grants: AccessGrant[],
  kind: string,
  id: string,
  memberships: CategoryMembership[] = [],
): Promise<AccessUser> {
  const user = await resolveUserWith(client);
  if (!user) throw new AccessError(401, "未授权，请先登录");
  if (!resolveEffectiveAccess(grants, toSubject(user), kind, id, memberships)) {
    throw new AccessError(403, `该资源需要更高权限（${kind}:${id}）`);
  }
  return user;
}

export async function assertSkillWith(
  client: any,
  grants: AccessGrant[],
  capability: string,
  memberships: CategoryMembership[] = [],
): Promise<AccessUser> {
  return assertEntitledWith(client, grants, "skill", capability, memberships);
}

// —— 请求作用域包装 ——
// RLS（subject_user_id = auth.uid()）保证只返回本人 grant；这里不带 subject 过滤即可。
async function fetchGrants(client: any): Promise<AccessGrant[]> {
  const { data } = await client
    .from("access_grants")
    .select("subject_user_id,resource_kind,resource_id,effect,expiry");
  return ((data ?? []) as any[]).map((r) => ({
    subjectUserId: r.subject_user_id,
    resourceKind: r.resource_kind,
    resourceId: r.resource_id,
    effect: r.effect,
    expiry: r.expiry,
  }));
}

async function fetchCategoryMemberships(client: any): Promise<CategoryMembership[]> {
  const { data } = await client
    .from("resource_category_memberships")
    .select("category_id,resource_kind,resource_id");
  return ((data ?? []) as any[]).map((r) => ({
    categoryId: r.category_id,
    resourceKind: r.resource_kind,
    resourceId: r.resource_id,
  }));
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
  const [grants, memberships] = await Promise.all([fetchGrants(client), fetchCategoryMemberships(client)]);
  return assertEntitledWith(client, grants, kind, id, memberships);
}

/** 技能能力守卫：检查 skill:<capability> grant（ADR-006 六能力）。 */
export async function assertSkill(capability: string): Promise<AccessUser> {
  return assertEntitled("skill", capability);
}

/**
 * WP-23 复审修复：模型资源 Skill-first 授权（skill grant 优先，兼容直接/遗留
 * model grant，见 lib/access/authz.resolveModelAccess）。与 assertEntitled 同一
 * 错误面（401/403 AccessError），供 compute/runs API 共用。
 */
export async function assertModelAccess(modelId: string): Promise<AccessUser> {
  const client = await supabaseServer();
  const user = await resolveUserWith(client);
  if (!user) throw new AccessError(401, "未授权，请先登录");
  const { grants, memberships } = await fetchAccessContext(client);
  if (!resolveModelAccess(grants, toSubject(user), modelId, memberships)) {
    throw new AccessError(403, `该资源需要更高权限（model:${modelId}）`);
  }
  return user;
}

// page-guard 复用的取数（避免它直接读表 / 重造引擎）。
export async function fetchAccessContext(
  client: any,
): Promise<{ grants: AccessGrant[]; memberships: CategoryMembership[] }> {
  const [grants, memberships] = await Promise.all([fetchGrants(client), fetchCategoryMemberships(client)]);
  return { grants, memberships };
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
