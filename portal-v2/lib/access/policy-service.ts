// 服务端策略服务（RA-3，ADR-007/008/010）。
//
// 结构性边界（checker N1）：这是请求路径上【唯一】导入 service-role 客户端（supabaseAdmin）
// 并对 access_grants / profiles.{role,status} 做写入、以及写 admin_audit_events 的模块。
// 任何其它 lib/ · app/ 模块都不得为「变更」目的导入 service-role 句柄。
//
// 设计：与 auth-server 一致的「可注入核心 *With(client,…) + 请求作用域无参包装」模式，
// 便于用内存假 client 做 hermetic 单测，零网络、零真实用户 ID。
//
// 事务性（AC-A09）：Supabase JS/PostgREST 无多语句事务，此处用「变更 → 审计 → 审计失败则补偿变更」
// 的应用级原子操作：任一成功变更都必然伴随一条不可变审计行；审计写失败则回滚该次变更，
// 保证「绝无未审计的变更」这一安全不变量。审计表 append-only（0005 无 UPDATE/DELETE RLS 策略），
// 本服务从不 update/delete admin_audit_events。

import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { GrantEffect, Role } from "@/lib/access/authz";

// ─────────────────────────────────────────────────────────────────────────────
// 类型
// ─────────────────────────────────────────────────────────────────────────────

/** 作用中的管理者（调用方）。 */
export interface Actor {
  userId: string;
  role: Role;
}

export interface PolicyContext {
  actor: Actor;
  /** 不可变单例 admin 的用户 ID（denylist 判定用）。 */
  adminUserId: string;
  /** 关联本次操作的相关性 ID，落入审计 detail。 */
  correlationId?: string | null;
}

export interface GrantParams {
  targetUserId: string;
  resourceKind: string;
  resourceId: string;
  effect?: GrantEffect;
}

export type PolicyOp =
  | { kind: "approve"; targetUserId: string }
  | { kind: "reject"; targetUserId: string }
  | ({ kind: "grant" } & GrantParams)
  | ({ kind: "revoke" } & GrantParams);

export interface UserRow {
  id: string;
  status: string | null;
  role: string | null;
  tier: string | null;
  created_at?: string | null;
}

export interface OwnerDataSnapshot {
  registration: unknown;
  permissions: unknown[];
  usage: unknown[];
  runs: unknown[];
}

export class PolicyError extends Error {
  constructor(public code: string, message: string, public status: 400 | 403 = 400) {
    super(message);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// validatePlan — 具体 denylist（checker N2 / FR-A10；AC-A07 对抗套件逐条覆盖）
// ─────────────────────────────────────────────────────────────────────────────

/** 授予这些能力 = 把某人提升为「完整 Owner / 审计者」，属 bootstrap（RA-5）专属，绝不经 typed API 授出。 */
export const PRIVILEGED_SKILLS = new Set(["access.manage", "audit.read", "run.read_all"]);

/**
 * 纯校验，命中任一规则即抛 PolicyError(403)。规则（与 ADR-008 §denylist 对应）：
 *  (i)   admin-singleton target：任何 op 都不得作用于 admin 单例（角色或授权）。
 *  (ii)  self-affecting：不得对「作用中的管理者本人」施加策略变更。
 *  (v)   admin demote/transfer：typed 语法本无角色转移动词；防御性拒绝任何携带 role=admin 的 op，
 *        且 (i) 已覆盖「以 admin 为目标」。
 *  (iv)  bulk/wildcard：拒绝 resourceId="*"／空／分类（<kind>_category）批量授权。
 *  (iii) 特权能力越权：拒绝经 typed API 授予 access.manage/audit.read/run.read_all（bootstrap 专属，
 *        比「超过 2 个 Owner」更严格——永不放行，故绝不会越过 2 个完整 Owner）。
 */
export function validatePlan(op: PolicyOp, ctx: PolicyContext): void {
  const target = op.targetUserId;

  // (i) admin-singleton target
  if (target && target === ctx.adminUserId) {
    throw new PolicyError("DENY_ADMIN_TARGET", "不可对 admin 单例执行策略变更", 403);
  }
  // (ii) self-affecting
  if (target && target === ctx.actor.userId) {
    throw new PolicyError("DENY_SELF", "不可对自己执行策略变更", 403);
  }
  // (v) admin demote/transfer（防御性；typed 语法无此动词）
  if ((op as { role?: string }).role === "admin") {
    throw new PolicyError("DENY_ADMIN_TRANSFER", "admin 角色为 bootstrap 专属，不可转移/授予", 403);
  }

  if (op.kind === "grant" || op.kind === "revoke") {
    const id = (op.resourceId ?? "").trim();
    // (iv) bulk/wildcard
    if (id === "*" || id === "" || op.resourceKind.endsWith("_category") || op.resourceKind === "*") {
      throw new PolicyError("DENY_WILDCARD", "不允许经 typed API 做批量/通配符/分类级授权", 403);
    }
  }
  if (op.kind === "grant") {
    // (iii) 特权能力越权
    if (op.resourceKind === "skill" && PRIVILEGED_SKILLS.has(op.resourceId)) {
      throw new PolicyError(
        "DENY_PRIVILEGED_SKILL",
        `能力 ${op.resourceId} 为 bootstrap 专属，不可经 admin API 授予`,
        403,
      );
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 审计化变更 helper（原子操作：变更 → 审计 → 审计失败补偿）
// ─────────────────────────────────────────────────────────────────────────────

interface AuditRowInput {
  event_type: string;
  actor: string;
  subject_user_id: string | null;
  purpose_code: string | null;
  detail: Record<string, unknown>;
}

async function insertAudit(client: any, row: AuditRowInput): Promise<string> {
  const { data, error } = await client
    .from("admin_audit_events")
    .insert({ ...row })
    .select("id")
    .single();
  if (error || !data?.id) {
    throw new PolicyError("AUDIT_WRITE_FAILED", "审计写入失败", 400);
  }
  return data.id as string;
}

async function auditedMutation(
  client: any,
  opts: { mutate: () => Promise<{ error?: any }>; compensate: () => Promise<void>; audit: AuditRowInput },
): Promise<string> {
  const m = await opts.mutate();
  if (m?.error) throw new PolicyError("MUTATION_FAILED", String(m.error?.message ?? "变更失败"), 400);
  try {
    return await insertAudit(client, opts.audit);
  } catch (e) {
    // 审计失败 ⇒ 回滚变更，绝不遗留未审计的变更。
    await opts.compensate();
    throw e;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 可注入核心：*With(client, …)
// ─────────────────────────────────────────────────────────────────────────────

async function readProfileField(client: any, id: string, col: string): Promise<any> {
  const { data } = await client.from("profiles").select(col).eq("id", id).single();
  return data?.[col] ?? null;
}

export async function approveRegistrationWith(client: any, targetUserId: string, ctx: PolicyContext): Promise<string> {
  validatePlan({ kind: "approve", targetUserId }, ctx);
  const prev = await readProfileField(client, targetUserId, "status");
  return auditedMutation(client, {
    mutate: () => client.from("profiles").update({ status: "active" }).eq("id", targetUserId),
    compensate: async () => {
      await client.from("profiles").update({ status: prev ?? "pending" }).eq("id", targetUserId);
    },
    audit: auditRow("registration_approved", ctx.actor.userId, targetUserId, null, { correlation_id: ctx.correlationId ?? null }),
  });
}

export async function rejectRegistrationWith(client: any, targetUserId: string, ctx: PolicyContext): Promise<string> {
  validatePlan({ kind: "reject", targetUserId }, ctx);
  const prev = await readProfileField(client, targetUserId, "status");
  return auditedMutation(client, {
    mutate: () => client.from("profiles").update({ status: "rejected" }).eq("id", targetUserId),
    compensate: async () => {
      await client.from("profiles").update({ status: prev ?? "pending" }).eq("id", targetUserId);
    },
    audit: auditRow("registration_rejected", ctx.actor.userId, targetUserId, null, { correlation_id: ctx.correlationId ?? null }),
  });
}

export async function grantWith(client: any, params: GrantParams, ctx: PolicyContext): Promise<string> {
  validatePlan({ kind: "grant", ...params }, ctx);
  const effect: GrantEffect = params.effect ?? "allow";
  const row = {
    subject_user_id: params.targetUserId,
    resource_kind: params.resourceKind,
    resource_id: params.resourceId,
    effect,
    origin: "admin_api",
    granted_by: ctx.actor.userId,
  };
  return auditedMutation(client, {
    mutate: () => client.from("access_grants").insert(row),
    compensate: async () => {
      await client
        .from("access_grants")
        .delete()
        .eq("subject_user_id", params.targetUserId)
        .eq("resource_kind", params.resourceKind)
        .eq("resource_id", params.resourceId)
        .eq("effect", effect);
    },
    audit: auditRow("grant_created", ctx.actor.userId, params.targetUserId, null, {
      resource_kind: params.resourceKind,
      resource_id: params.resourceId,
      effect,
      correlation_id: ctx.correlationId ?? null,
    }),
  });
}

export async function revokeWith(client: any, params: GrantParams, ctx: PolicyContext): Promise<string> {
  validatePlan({ kind: "revoke", ...params }, ctx);
  const effect: GrantEffect = params.effect ?? "allow";
  // 先读旧行以便补偿（审计失败时可复原被撤销的 grant）。
  const { data: prior } = await client
    .from("access_grants")
    .select("*")
    .eq("subject_user_id", params.targetUserId)
    .eq("resource_kind", params.resourceKind)
    .eq("resource_id", params.resourceId)
    .eq("effect", effect)
    .single();
  return auditedMutation(client, {
    mutate: () =>
      client
        .from("access_grants")
        .delete()
        .eq("subject_user_id", params.targetUserId)
        .eq("resource_kind", params.resourceKind)
        .eq("resource_id", params.resourceId)
        .eq("effect", effect),
    compensate: async () => {
      if (prior) await client.from("access_grants").insert(prior);
    },
    audit: auditRow("grant_revoked", ctx.actor.userId, params.targetUserId, null, {
      resource_kind: params.resourceKind,
      resource_id: params.resourceId,
      effect,
      correlation_id: ctx.correlationId ?? null,
    }),
  });
}

/** 记录类别：admin 可读的 Owner-private 数据分区。 */
export const OWNER_RECORD_CLASSES = ["registration", "permissions", "usage", "runs"] as const;

export interface InspectResult {
  auditEventId: string;
  correlationId: string | null;
  recordClasses: readonly string[];
  data: OwnerDataSnapshot;
}

export async function inspectOwnerDataWith(
  client: any,
  targetUserId: string,
  purposeCode: string,
  ctx: PolicyContext,
): Promise<InspectResult> {
  // owner-to-owner 拒绝（AC-A12）：仅 admin 可查阅 Owner-private 数据。
  if (ctx.actor.role !== "admin") {
    throw new PolicyError("DENY_OWNER_TO_OWNER", "owner 不可查阅其它 owner 的私有数据", 403);
  }
  if (!targetUserId) throw new PolicyError("INVALID_REQUEST", "缺少目标用户", 400);
  if (!purposeCode || !purposeCode.trim()) {
    throw new PolicyError("PURPOSE_REQUIRED", "查阅 Owner 数据必须提供 purpose code", 400);
  }

  const registration =
    (await client.from("profiles").select("id,status,role,tier,created_at").eq("id", targetUserId).single()).data ?? null;
  const permissions =
    (await client.from("access_grants").select("*").eq("subject_user_id", targetUserId)).data ?? [];
  const usage = (await client.from("usage").select("*").eq("user_id", targetUserId)).data ?? [];
  const runs = (await client.from("memory_items").select("*").eq("user_id", targetUserId)).data ?? [];

  // 每次读取都必须审计（AC-A12）；审计失败 ⇒ 拒绝把数据交给调用方（不返回未审计的读）。
  const auditEventId = await insertAudit(
    client,
    auditRow("owner_data_inspected", ctx.actor.userId, targetUserId, purposeCode, {
      record_classes: [...OWNER_RECORD_CLASSES],
      correlation_id: ctx.correlationId ?? null,
    }),
  );

  return {
    auditEventId,
    correlationId: ctx.correlationId ?? null,
    recordClasses: [...OWNER_RECORD_CLASSES],
    data: { registration, permissions, usage, runs },
  };
}

export async function listUsersWith(client: any): Promise<UserRow[]> {
  const { data } = await client.from("profiles").select("id,status,role,tier,created_at").order("created_at");
  return (data ?? []) as UserRow[];
}

function auditRow(
  event_type: string,
  actor: string,
  subject_user_id: string | null,
  purpose_code: string | null,
  detail: Record<string, unknown>,
): AuditRowInput {
  return { event_type, actor, subject_user_id, purpose_code, detail };
}

// ─────────────────────────────────────────────────────────────────────────────
// 请求作用域包装：构造 service-role client（仅本模块）
// ─────────────────────────────────────────────────────────────────────────────

async function resolveAdminUserId(client: any): Promise<string> {
  const { data } = await client.from("profiles").select("id").eq("role", "admin").single();
  return data?.id ?? "";
}

async function ctxFor(client: any, actor: Actor, correlationId?: string | null): Promise<PolicyContext> {
  return { actor, adminUserId: await resolveAdminUserId(client), correlationId: correlationId ?? null };
}

export async function listUsers(): Promise<UserRow[]> {
  return listUsersWith(supabaseAdmin());
}

export async function approveRegistration(targetUserId: string, actor: Actor, correlationId?: string | null): Promise<string> {
  const client = supabaseAdmin();
  return approveRegistrationWith(client, targetUserId, await ctxFor(client, actor, correlationId));
}

export async function rejectRegistration(targetUserId: string, actor: Actor, correlationId?: string | null): Promise<string> {
  const client = supabaseAdmin();
  return rejectRegistrationWith(client, targetUserId, await ctxFor(client, actor, correlationId));
}

export async function grant(params: GrantParams, actor: Actor, correlationId?: string | null): Promise<string> {
  const client = supabaseAdmin();
  return grantWith(client, params, await ctxFor(client, actor, correlationId));
}

export async function revoke(params: GrantParams, actor: Actor, correlationId?: string | null): Promise<string> {
  const client = supabaseAdmin();
  return revokeWith(client, params, await ctxFor(client, actor, correlationId));
}

export async function inspectOwnerData(
  targetUserId: string,
  purposeCode: string,
  actor: Actor,
  correlationId?: string | null,
): Promise<InspectResult> {
  const client = supabaseAdmin();
  return inspectOwnerDataWith(client, targetUserId, purposeCode, await ctxFor(client, actor, correlationId));
}
