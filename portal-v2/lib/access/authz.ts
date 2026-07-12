// 纯函数授权核心（grant-based，替代旧 tier entitlements）。
// 语义（ADR-006/007）：
//   1. 生命周期短路：status 非 active（pending/rejected/disabled）⇒ 一律 deny，位于资源授权之上。
//   2. 过期过滤：带 expiry 且已过期的 grant 直接剔除。
//   3. 候选匹配：直接匹配（kind+id）或分类展开（<kind>_category + membership）。
//   4. deny 优先：命中的候选里只要有一条 deny ⇒ deny。
//   5. allow：命中的候选里有 allow 且无 deny ⇒ allow。
//   6. 默认拒绝地板：无任何命中 ⇒ deny。
// 无通配符：resource_id "*" 只字面匹配名为 "*" 的资源，不再解锁整个 kind。

export type AccountStatus = "pending" | "active" | "rejected" | "disabled";
export type GrantEffect = "allow" | "deny";
export type Role = "admin" | "owner" | null;

export interface AccessGrant {
  /** 若存在则按 subject 作用域过滤；由 RLS 保证只返回本人 grant，这里再防御性过滤。 */
  subjectUserId?: string | null;
  resourceKind: string; // "model" | "model_category" | "app" | "skill" ...
  resourceId: string;
  effect: GrantEffect;
  /** ISO 时间戳；null/undefined = 永不过期。 */
  expiry?: string | null;
}

export interface AccessSubject {
  userId: string;
  role: Role;
  status: AccountStatus;
}

export interface CategoryMembership {
  categoryId: string;
  resourceKind: string;
  resourceId: string;
}

const CATEGORY_SUFFIX = "_category";

function notExpired(g: AccessGrant, now: Date): boolean {
  if (g.expiry === null || g.expiry === undefined || g.expiry === "") return true;
  const t = new Date(g.expiry).getTime();
  if (Number.isNaN(t)) return true; // 无法解析的 expiry 视为未过期（保守：不因脏数据而误 deny 合法 grant）
  return t > now.getTime();
}

function matchesResource(
  g: AccessGrant,
  resourceKind: string,
  resourceId: string,
  memberships: CategoryMembership[],
): boolean {
  // 直接匹配。
  if (g.resourceKind === resourceKind && g.resourceId === resourceId) return true;
  // 分类展开：grant 落在 "<kind>_category" 上，且该 category 通过 membership 包含目标资源。
  if (g.resourceKind === resourceKind + CATEGORY_SUFFIX) {
    return memberships.some(
      (m) => m.categoryId === g.resourceId && m.resourceKind === resourceKind && m.resourceId === resourceId,
    );
  }
  return false;
}

export function resolveEffectiveAccess(
  grants: AccessGrant[],
  subject: AccessSubject,
  resourceKind: string,
  resourceId: string,
  categoryMemberships: CategoryMembership[] = [],
  now: Date = new Date(),
): boolean {
  // 1. 生命周期短路 — 只有 active 继续，其余一律 deny（区别于「无权限」）。
  if (subject.status !== "active") return false;

  // 2+3. subject 作用域 + 过期过滤 → 候选匹配。
  const matched = grants.filter(
    (g) =>
      (g.subjectUserId == null || g.subjectUserId === subject.userId) &&
      notExpired(g, now) &&
      matchesResource(g, resourceKind, resourceId, categoryMemberships),
  );

  // 4. deny 优先。
  if (matched.some((g) => g.effect === "deny")) return false;
  // 5. allow。
  if (matched.some((g) => g.effect === "allow")) return true;
  // 6. 默认拒绝地板。
  return false;
}

/** 技能能力（kind = "skill"）便捷解析：resolveEffectiveAccess 的薄封装。 */
export function hasSkill(
  grants: AccessGrant[],
  subject: AccessSubject,
  capability: string,
  categoryMemberships: CategoryMembership[] = [],
  now: Date = new Date(),
): boolean {
  return resolveEffectiveAccess(grants, subject, "skill", capability, categoryMemberships, now);
}
