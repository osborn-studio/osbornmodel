// 纯函数：中间件门禁决策（与 Next/Supabase I/O 解耦，便于单测）。
// RA-2：在「资源鉴权」之上新增账号生命周期隔离（pending/disabled 的会话被拦在资源层之上，
// 与「未授权」以及「权限不足(entitlement 403)」三者语义互不相同）。

export type LifecycleStatus = "active" | "pending" | "rejected" | "disabled";
export type LifecycleCode = "ACCOUNT_PENDING" | "ACCOUNT_DISABLED";

export interface GateContext {
  hasSession: boolean;
  // 会话对应的 profiles.status。RA-1 拥有该列；RA-2 只读。
  // 缺失（触发器竞态/失败）按 ADR-007 视为 pending → 拒绝（绝不回落为放行）。
  status?: LifecycleStatus | null;
}

export type GateDecision =
  | { action: "pass" }
  | { action: "unauthorized" }
  | { action: "redirect"; to: "/login" | "/pending"; from: string }
  // 生命周期拦截：kind=api → 403 {code}；kind=page → 重定向 /pending。
  | { action: "blocked_lifecycle"; code: LifecycleCode; kind: "api" | "page" };

// 公共路径：无论有无会话都放行（登录/注册/找回/重置/回调/认证 API/待激活页）。
// 说明：/api/auth/ 前缀覆盖 login/logout/register/recover/reset 全部认证端点；
// /pending、/recover、/reset、/register 为无需活跃会话即可访问的表单/信息页。
const PUBLIC_PREFIXES = [
  "/login",
  "/register",
  "/recover",
  "/reset",
  "/pending",
  "/auth/callback",
  "/auth/confirm",
  "/api/auth/",
];

// 导出：供 proxy 在「非公共路径」才查 status（省一次查询），保持单一真源。
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p));
}

// 非活跃状态 → 对应拦截码。pending/未知/缺失 → ACCOUNT_PENDING；disabled/rejected → ACCOUNT_DISABLED。
function lifecycleCode(status?: LifecycleStatus | null): LifecycleCode {
  return status === "disabled" || status === "rejected" ? "ACCOUNT_DISABLED" : "ACCOUNT_PENDING";
}

// 生命周期拦截的用户可见文案（唯一真源）。proxy 与测试都引用此函数，
// 避免 proxy 内联副本与断言脱节（cross-review S1）。严格不含升级/权限文案，
// 与 entitlement 403 语义区分。
export function lifecycleMessage(code: LifecycleCode): string {
  return code === "ACCOUNT_DISABLED" ? "账号已停用" : "账号待激活，等待管理员审批";
}

export function decideGate(pathname: string, ctx: GateContext): GateDecision {
  if (isPublicPath(pathname)) return { action: "pass" };

  const isApi = pathname.startsWith("/api/");
  if (!ctx.hasSession) {
    return isApi ? { action: "unauthorized" } : { action: "redirect", to: "/login", from: pathname };
  }

  // 有会话：先做生命周期检查（在资源鉴权之上）。仅 active 放行。
  if (ctx.status !== "active") {
    return isApi
      ? { action: "blocked_lifecycle", code: lifecycleCode(ctx.status), kind: "api" }
      : { action: "blocked_lifecycle", code: lifecycleCode(ctx.status), kind: "page" };
  }

  return { action: "pass" };
}
