// 服务端策略服务（RA-3，ADR-007/008/010）。
//
// 结构性边界（checker N1）：这是请求路径上【唯一】导入 service-role 客户端（supabaseAdmin）
// 并对 access_grants / profiles.{role,status} 做写入、以及写 admin_audit_events 的模块。
// 任何其它 lib/ · app/ 模块都不得为「变更」目的导入 service-role 句柄。
//
// 设计：与 auth-server 一致的「可注入核心 *With(client,…) + 请求作用域无参包装」模式，
// 便于用内存假 client 做 hermetic 单测，零网络、零真实用户 ID。
//
// 事务性（AC-A09 · 0006 已落地）：admin 四变更（approve/reject/grant/revoke）走 0006 的单事务 RPC
// （supabase/migrations/0006_policy_hardening.sql：mutation+audit 原子，特权上限在 DB 内以 advisory
// 事务锁强制，审计表有真 append-only 触发器，函数仅 service_role 可执行）。
// auditedMutation（compensated mutation + 孤儿检测）仅保留给 autoPromoteEarlyOwner（登录路径，
// 低风险 best-effort）：正常路径审计失败则补偿回滚；补偿也失败 ⇒ audit_orphan_detected 标记 +
// ORPHANED_UNAUDITED_MUTATION 响亮抛出（cross-review S1），绝不静默。
//
// assertPrivilegedSkillCap 保留为 TS 预检查（友好 403 文案）；真不变量由 policy_grant RPC 强制。

import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { GrantEffect, Role } from "@/lib/access/authz";
import { redact, logDiagnostic } from "@/lib/access/error-diagnostics";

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
  // `message` 仅供服务端；外部响应文案恒由 code 经 genericMessage 决定，绝不回传 message/diagnostic。
  // `diagnostic` 保存原始 cause（DB/Supabase 报错）仅供脱敏后写诊断日志，绝不序列化到响应。
  constructor(
    public code: string,
    message: string,
    public status: 400 | 403 | 500 = 400,
    public diagnostic?: string,
  ) {
    super(message);
  }
}

// 资源标识归一化（cheap hardening N1）：kind trim+小写；id 仅 trim（skill 能力 id 保持精确大小写，
// 与 assertSkill 的字面匹配一致）。防止 "Skill"/"MODEL_CATEGORY" 之类混写绕过 denylist。
export function normalizeKind(kind: string): string {
  return (kind ?? "").trim().toLowerCase();
}
export function normalizeId(id: string): string {
  return (id ?? "").trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// validatePlan — 具体 denylist（checker N2 / FR-A10；AC-A07 对抗套件逐条覆盖）
// ─────────────────────────────────────────────────────────────────────────────

// 特权能力：持有 = 成为「完整 Owner / 审计者」。经 typed API 授予时受 ≤2 持有者的数量上限约束
// （count cap，见 assertPrivilegedSkillCap），而非一律禁授——否则 2 个完整 Owner 永远无法通过
// 审计化的 typed API 被开通（provisioning：owner 自注册→admin 批准→admin 授权）。
export const PRIVILEGED_SKILLS = new Set(["access.manage", "audit.read", "run.read_all"]);

/** 一个特权能力至多允许的持有者数（= 2 个完整 Owner）。 */
export const PRIVILEGED_SKILL_MAX_HOLDERS = 2;

/**
 * 纯静态校验，命中任一规则即抛 PolicyError(403)。规则（与 ADR-008 §denylist 对应）：
 *  (i)   admin-singleton target：任何 op 都不得作用于 admin 单例（角色或授权）。
 *  (ii)  self-affecting：不得对「作用中的管理者本人」施加策略变更。
 *  (v)   admin demote/transfer：typed 语法本无角色转移动词；防御性拒绝任何携带 role=admin 的 op，
 *        且 (i) 已覆盖「以 admin 为目标」。
 *  (iv)  bulk/wildcard：拒绝 resourceId="*"／空／分类（<kind>_category）批量授权。
 * 说明：特权能力越权（规则 iii）不是纯静态规则——它取决于当前持有者数，故在 grantWith 里以
 * count cap（assertPrivilegedSkillCap，需读库）强制，不在此处。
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
    // N1：归一化后再判定，防止混写大小写绕过。
    const nk = normalizeKind(op.resourceKind);
    const id = normalizeId(op.resourceId);
    // (iv) bulk/wildcard
    if (id === "*" || id === "" || nk.endsWith("_category") || nk === "*") {
      throw new PolicyError("DENY_WILDCARD", "不允许经 typed API 做批量/通配符/分类级授权", 403);
    }
  }
}

/**
 * 特权能力 count cap（cross-review B1）：读当前 `skill:<cap>` 的 allow 持有者集合，
 * 若目标尚非持有者且已达上限 ⇒ 拒绝 DENY_PRIVILEGED_SKILL_CAP；对既有持有者再授予为幂等允许。
 * 仅对 effect=allow 生效（deny 不构成「持有」，不占额度）。
 *
 * 0006 起这只是 TS 层预检查（更友好的 403 文案与早退）；强不变量由 policy_grant RPC 内的
 * advisory 事务锁强制（并发下上限成立，见 0006_policy_hardening.sql）。
 */
export async function fetchPrivilegedSkillHolders(client: any, capability: string): Promise<Set<string>> {
  const { data } = await client
    .from("access_grants")
    .select("subject_user_id")
    .eq("resource_kind", "skill")
    .eq("resource_id", capability)
    .eq("effect", "allow");
  return new Set(((data ?? []) as { subject_user_id: string }[]).map((r) => r.subject_user_id));
}

async function assertPrivilegedSkillCap(client: any, targetUserId: string, resourceKind: string, resourceId: string, effect: GrantEffect): Promise<void> {
  if (effect !== "allow" || resourceKind !== "skill" || !PRIVILEGED_SKILLS.has(resourceId)) return;
  const holders = await fetchPrivilegedSkillHolders(client, resourceId);
  if (holders.has(targetUserId)) return; // 幂等：既有持有者不占新增额度
  if (holders.size >= PRIVILEGED_SKILL_MAX_HOLDERS) {
    throw new PolicyError(
      "DENY_PRIVILEGED_SKILL_CAP",
      `能力 ${resourceId} 至多 ${PRIVILEGED_SKILL_MAX_HOLDERS} 个持有者（完整 Owner），不可再增`,
      403,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 审计化变更 helper（best-effort compensated mutation with explicit orphan detection：
// 变更 → 审计 → 审计失败则补偿；非单事务，mutation+audit 的真正单事务保证只属于未来 0006 RPC）
// ─────────────────────────────────────────────────────────────────────────────

interface AuditRowInput {
  event_type: string;
  actor: string;
  subject_user_id: string | null;
  purpose_code: string | null;
  detail: Record<string, unknown>;
}

/** 抽取「服务端可见」的原始 cause（优先 PolicyError.diagnostic），仅用于日志/标记，绝不进响应体。 */
function causeOf(e: unknown): string {
  if (e instanceof PolicyError) return e.diagnostic ?? e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

async function insertAudit(client: any, row: AuditRowInput): Promise<string> {
  const { data, error } = await client
    .from("admin_audit_events")
    .insert({ ...row })
    .select("id")
    .single();
  if (error || !data?.id) {
    // 原始报错只入 diagnostic（服务端），message 保持通用；外部响应另经 genericMessage 决定。
    throw new PolicyError("AUDIT_WRITE_FAILED", "审计写入失败", 400, error?.message ? String(error.message) : undefined);
  }
  return data.id as string;
}

export async function auditedMutation(
  client: any,
  opts: {
    mutate: () => Promise<{ error?: any }>;
    compensate: () => Promise<void>;
    audit: AuditRowInput;
    correlationId?: string | null;
  },
): Promise<string> {
  const cid = opts.correlationId ?? null;
  const m = await opts.mutate();
  if (m?.error) {
    const err = new PolicyError("MUTATION_FAILED", "变更失败", 400, m.error?.message ? String(m.error.message) : undefined);
    logDiagnostic(cid, redact(err.diagnostic ?? err.message));
    throw err;
  }
  let auditErr: unknown;
  try {
    return await insertAudit(client, opts.audit);
  } catch (e) {
    auditErr = e;
  }
  // 审计失败 ⇒ 记一条脱敏诊断，再回滚变更。补偿成功 ⇒ 抛原始审计错误（无遗留变更）。
  logDiagnostic(cid, redact(causeOf(auditErr)));
  try {
    await opts.compensate();
  } catch (compErr) {
    // 补偿也失败：变更已生效、既无审计又回滚不掉。尽力写孤儿标记（保留原始 cause，服务端）、
    // 记一条脱敏诊断，并抛可辨识错误——.causes 仅供服务端追溯，绝不序列化到响应（S1 + N2）。
    await tryWriteOrphanMarker(client, opts.audit, auditErr, compErr);
    logDiagnostic(cid, redact(`ORPHANED ${opts.audit.event_type}: audit=${causeOf(auditErr)}; compensate=${causeOf(compErr)}`));
    const orphan = new PolicyError(
      "ORPHANED_UNAUDITED_MUTATION",
      `未审计的变更无法回滚：${opts.audit.event_type}`,
      500,
    );
    (orphan as { causes?: unknown }).causes = { audit: causeOf(auditErr), compensate: causeOf(compErr) };
    throw orphan;
  }
  throw auditErr;
}

/** 尽力写一条 audit_orphan_detected 标记（best-effort；失败也吞掉，调用方随后抛 ORPHANED 错误）。 */
async function tryWriteOrphanMarker(client: any, audit: AuditRowInput, auditErr: unknown, compErr: unknown): Promise<void> {
  try {
    await client.from("admin_audit_events").insert({
      event_type: "audit_orphan_detected",
      actor: audit.actor,
      subject_user_id: audit.subject_user_id,
      purpose_code: null,
      detail: {
        // 标记行是服务端内部记录（非外部响应），刻意保留原始 cause 以便追溯（owner N2 允许）。
        orphaned_event: audit.event_type,
        orphaned_detail: audit.detail,
        audit_error: causeOf(auditErr),
        compensate_error: causeOf(compErr),
      },
    });
  } catch {
    /* 标记也写不进去——已尽力；ORPHANED 错误仍会在日志/监控中响亮可见。 */
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 可注入核心：*With(client, …)
// ─────────────────────────────────────────────────────────────────────────────

async function readProfileField(client: any, id: string, col: string): Promise<any> {
  const { data } = await client.from("profiles").select(col).eq("id", id).single();
  return data?.[col] ?? null;
}

// 0006：策略变更走单事务 RPC（mutation+audit 原子，DB 内 advisory 锁强制特权上限）。
// 错误映射：DB raise 的可辨识码 → 对应 PolicyError；其余 → MUTATION_FAILED（原始 cause 只进诊断）。
async function rpcMutation(client: any, fn: string, args: Record<string, unknown>, correlationId?: string | null): Promise<string> {
  const { data, error } = await client.rpc(fn, args);
  if (error) {
    const msg = String((error as { message?: unknown })?.message ?? error);
    if (msg.includes("DENY_PRIVILEGED_SKILL_CAP")) {
      throw new PolicyError("DENY_PRIVILEGED_SKILL_CAP", `特权能力至多 ${PRIVILEGED_SKILL_MAX_HOLDERS} 个持有者`, 403, msg);
    }
    logDiagnostic(correlationId ?? null, redact(msg));
    throw new PolicyError("MUTATION_FAILED", "变更失败", 400, msg);
  }
  if (!data) {
    throw new PolicyError("AUDIT_WRITE_FAILED", "审计写入失败", 400, `rpc ${fn} returned no audit id`);
  }
  return data as string;
}

export async function approveRegistrationWith(client: any, targetUserId: string, ctx: PolicyContext): Promise<string> {
  validatePlan({ kind: "approve", targetUserId }, ctx);
  return rpcMutation(
    client,
    "policy_approve_registration",
    { p_target: targetUserId, p_actor: ctx.actor.userId, p_correlation: ctx.correlationId ?? null },
    ctx.correlationId,
  );
}

export async function rejectRegistrationWith(client: any, targetUserId: string, ctx: PolicyContext): Promise<string> {
  validatePlan({ kind: "reject", targetUserId }, ctx);
  return rpcMutation(
    client,
    "policy_reject_registration",
    { p_target: targetUserId, p_actor: ctx.actor.userId, p_correlation: ctx.correlationId ?? null },
    ctx.correlationId,
  );
}

export async function grantWith(client: any, params: GrantParams, ctx: PolicyContext): Promise<string> {
  // N1：先归一化，再校验/落库，保证 denylist 与存储一致。
  const resourceKind = normalizeKind(params.resourceKind);
  const resourceId = normalizeId(params.resourceId);
  const effect: GrantEffect = params.effect ?? "allow";
  validatePlan({ kind: "grant", targetUserId: params.targetUserId, resourceKind, resourceId, effect }, ctx);
  // B1：特权能力 count cap（≤2 持有者）——TS 预检查给友好错误；真不变量在 0006 RPC 内以 advisory 锁强制。
  await assertPrivilegedSkillCap(client, params.targetUserId, resourceKind, resourceId, effect);
  return rpcMutation(
    client,
    "policy_grant",
    {
      p_target: params.targetUserId,
      p_kind: resourceKind,
      p_id: resourceId,
      p_effect: effect,
      p_actor: ctx.actor.userId,
      p_correlation: ctx.correlationId ?? null,
    },
    ctx.correlationId,
  );
}

export async function revokeWith(client: any, params: GrantParams, ctx: PolicyContext): Promise<string> {
  const resourceKind = normalizeKind(params.resourceKind);
  const resourceId = normalizeId(params.resourceId);
  const effect: GrantEffect = params.effect ?? "allow";
  validatePlan({ kind: "revoke", targetUserId: params.targetUserId, resourceKind, resourceId, effect }, ctx);
  return rpcMutation(
    client,
    "policy_revoke",
    {
      p_target: params.targetUserId,
      p_kind: resourceKind,
      p_id: resourceId,
      p_effect: effect,
      p_actor: ctx.actor.userId,
      p_correlation: ctx.correlationId ?? null,
    },
    ctx.correlationId,
  );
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

  // 每次读取都必须审计（AC-A12）；审计失败 ⇒ 记一条脱敏诊断，并拒绝把数据交给调用方（不返回未审计的读）。
  let auditEventId: string;
  try {
    auditEventId = await insertAudit(
      client,
      auditRow("owner_data_inspected", ctx.actor.userId, targetUserId, purposeCode, {
        record_classes: [...OWNER_RECORD_CLASSES],
        correlation_id: ctx.correlationId ?? null,
      }),
    );
  } catch (e) {
    logDiagnostic(ctx.correlationId, redact(causeOf(e)));
    throw e;
  }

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

// ─────────────────────────────────────────────────────────────────────────────
// 首批席位自动 Owner（owner 决策 2026-07-12：不预设名单，前 N 个登录的人自动成为 active owner）。
// 开关是 access_stage_policies.internal_beta 的 config.auto_owner_slots（版本化配置，ADR-010）：
// 缺失/非正数 ⇒ 关闭（fail-closed，与 ACCESS_ADMIN_ENABLED 同姿态）。
// 只授【非特权】基础能力——access.manage/audit.read/run.read_all 仍只经 admin API 显式授予，
// 不受此路径影响（特权 skill ≤2 持有者的上限由 assertPrivilegedSkillCap 守）。
// 席位统计是 count-then-write（TOCTOU，与 assertPrivilegedSkillCap 同为 best-effort）：并发登录
// 极端下可能多占 1 席——内测规模可接受，真正的席位约束属 0006 事务硬化。
// ─────────────────────────────────────────────────────────────────────────────

/** 自动 Owner 的基础授权矩阵（全模型 + 应用 + 3 项非特权 skill）。 */
export const OWNER_BASE_GRANTS: ReadonlyArray<{ resource_kind: string; resource_id: string }> = [
  { resource_kind: "model_category", resource_id: "all-models" },
  { resource_kind: "app_category", resource_id: "all-apps" },
  { resource_kind: "skill", resource_id: "model.run" },
  { resource_kind: "skill", resource_id: "run.read_own" },
  { resource_kind: "skill", resource_id: "run.export_own" },
];

/**
 * 登录成功后调用：若自动席位仍有空缺且该用户是「pending 且无角色」的新用户，则提升为
 * active owner 并落基础授权 + 审计。任何失败只记诊断、返回 false——绝不破坏登录路径。
 */
export async function autoPromoteEarlyOwnerWith(
  client: any,
  userId: string,
  correlationId?: string | null,
): Promise<boolean> {
  const cid = correlationId ?? null;
  try {
    if (!userId) return false;
    // 1. 槽位开关（fail-closed）。
    const { data: sp } = await client
      .from("access_stage_policies")
      .select("config")
      .eq("stage", "internal_beta")
      .single();
    const slots = Number((sp?.config as { auto_owner_slots?: unknown } | null)?.auto_owner_slots ?? 0);
    if (!Number.isFinite(slots) || slots <= 0) return false;
    // 2. 幂等 & 边界：只动「pending 且 role 为空」的新用户；admin/既有 owner/disabled 一律不动。
    const { data: prof } = await client.from("profiles").select("status,role").eq("id", userId).single();
    if (!prof || prof.status !== "pending" || prof.role != null) return false;
    // 3. 席位统计（best-effort，见模块头注）。
    const { data: owners } = await client.from("profiles").select("id").eq("role", "owner");
    const occupied = owners?.length ?? 0;
    if (occupied >= slots) return false;
    // 4. 提升（compensated mutation + 审计；audit 失败则回滚提升）。
    await auditedMutation(client, {
      mutate: () => client.from("profiles").update({ role: "owner", status: "active" }).eq("id", userId),
      compensate: async () => {
        await client.from("profiles").update({ role: null, status: "pending" }).eq("id", userId);
      },
      audit: {
        event_type: "auto_owner_promotion",
        actor: userId,
        subject_user_id: userId,
        purpose_code: "auto_owner_slot",
        detail: {
          slots,
          occupied_before: occupied,
          grants: OWNER_BASE_GRANTS.map((g) => `${g.resource_kind}:${g.resource_id}`),
          correlation_id: cid,
        },
      },
      correlationId: cid,
    });
    // 5. 基础授权（提升已审计成功后写入；单条失败只记诊断，admin 可经 API 补授）。
    for (const g of OWNER_BASE_GRANTS) {
      const { error } = await client
        .from("access_grants")
        .insert({ subject_user_id: userId, ...g, effect: "allow", origin: "auto_owner" });
      if (error) {
        logDiagnostic(cid, redact(`auto_owner grant ${g.resource_kind}:${g.resource_id} failed: ${causeOf(error)}`));
      }
    }
    return true;
  } catch (e) {
    logDiagnostic(cid, redact(`auto_owner_promotion failed: ${causeOf(e)}`));
    return false;
  }
}

/** 请求作用域包装：服务角色句柄仅在本模块内构造（checker N1）。 */
export async function autoPromoteEarlyOwner(userId: string, correlationId?: string | null): Promise<boolean> {
  return autoPromoteEarlyOwnerWith(supabaseAdmin(), userId, correlationId);
}

// ─────────────────────────────────────────────────────────────────────────────
// 首次登录即开户（owner 决策 2026-07-12 第二则：「对邮箱没有要求，首次登录默认密码 12345678」）。
// 语义：登录失败且提交的密码恰为 DEFAULT_PASSWORD 时——
//   - 账号不存在 ⇒ 用默认密码创建（email_confirm=true，无需邮箱验证）；
//   - 账号存在但【从未登录过】（last_sign_in_at 为空，如注册后未验证邮箱）⇒ 重置为默认密码并确认邮箱；
//   - 已登录过的账号 ⇒ 绝不重置（防止用默认密码接管在用账号）。
// 与 autoPromoteEarlyOwner 配合：provision 后登录成功，即走首批席位提升。
// 风险口径（owner 已接受，内测姿态）：任何知道站点的人都能用默认密码开户；席位满后新账号
// 落 pending，不获得任何资源。任何失败只记诊断并返回 false，登录路径回落为 INVALID_CREDENTIALS。
// ─────────────────────────────────────────────────────────────────────────────

const PROVISION_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** 窄注入接口：仅取 GoTrue admin 的三个方法，便于 hermetic 单测（checker N1 同款模式）。 */
export interface AuthAdminLike {
  listUsers(params: { page: number; perPage: number }): Promise<{ data: { users: Array<{ id: string; email?: string | null; last_sign_in_at?: string | null }> } | null; error: unknown }>;
  createUser(attrs: { email: string; password: string; email_confirm: boolean }): Promise<{ data: unknown; error: { message?: string } | null }>;
  updateUserById(id: string, attrs: { password: string; email_confirm: boolean }): Promise<{ data: unknown; error: { message?: string } | null }>;
}

export async function provisionFirstLoginWith(
  authAdmin: AuthAdminLike,
  email: string,
  defaultPassword: string,
): Promise<boolean> {
  try {
    const normalized = email.trim().toLowerCase();
    if (!PROVISION_EMAIL_RE.test(normalized)) return false;
    // 现存账号扫描（内测规模 << 1000；GoTrue admin 无按邮箱过滤的稳定接口）。
    const { data, error } = await authAdmin.listUsers({ page: 1, perPage: 1000 });
    if (error) {
      logDiagnostic(null, redact(`first-login listUsers failed: ${causeOf(error)}`));
      return false;
    }
    const existing = (data?.users ?? []).find((u) => (u.email ?? "").toLowerCase() === normalized);
    if (!existing) {
      const { error: cErr } = await authAdmin.createUser({ email: normalized, password: defaultPassword, email_confirm: true });
      if (cErr) {
        logDiagnostic(null, redact(`first-login createUser failed: ${causeOf(cErr)}`));
        return false;
      }
      return true;
    }
    // 存在但从未登录：允许「默认密码首登」覆盖注册期密码 + 免邮箱验证。
    if (!existing.last_sign_in_at) {
      const { error: uErr } = await authAdmin.updateUserById(existing.id, { password: defaultPassword, email_confirm: true });
      if (uErr) {
        logDiagnostic(null, redact(`first-login updateUser failed: ${causeOf(uErr)}`));
        return false;
      }
      return true;
    }
    return false; // 已登录过 ⇒ 默认密码永不生效
  } catch (e) {
    logDiagnostic(null, redact(`first-login provisioning failed: ${causeOf(e)}`));
    return false;
  }
}

/** 请求作用域包装：服务角色句柄仅在本模块内构造（checker N1）。 */
export async function provisionFirstLogin(email: string, defaultPassword: string): Promise<boolean> {
  return provisionFirstLoginWith(supabaseAdmin().auth.admin as unknown as AuthAdminLike, email, defaultPassword);
}

// ─────────────────────────────────────────────────────────────────────────────
// 全量操作记录（owner 决策 2026-07-12 第四则：「admin/root 可看所有人的操作记录，
// 其他账号只能看自己的」）。admin-only；读必审计（AC-A12 同姿态：审计写失败 ⇒ 拒绝返回数据）；
// 逐条带 user_email 归属（经 GoTrue admin listUsers 映射，内测规模 << 1000）。
// 非 admin 的「只看自己」不经此处——走用户作用域 client + RLS（memory_self）天然隔离。
// ─────────────────────────────────────────────────────────────────────────────

export interface HistoryItemAll {
  id: string;
  user_id: string;
  user_email: string | null;
  kind: string;
  title: string;
  source_ref?: string | null;
  created_at: string;
}

export interface UsageEventRowWithEmail {
  id: string;
  user_id: string;
  user_email: string | null;
  event_kind: "page_view" | "feature_request";
  route: string;
  http_method: string;
  resource_type: string;
  resource_id: string;
  created_at: string;
}

export async function listAllHistoryWith(
  client: any,
  authAdmin: Pick<AuthAdminLike, "listUsers">,
  actor: Actor,
  q?: string | null,
  correlationId?: string | null,
  k = 100,
): Promise<HistoryItemAll[]> {
  if (actor.role !== "admin") {
    throw new PolicyError("DENY_OWNER_TO_OWNER", "仅 admin 可查看全量操作记录", 403);
  }
  let query = client
    .from("memory_items")
    .select("id,user_id,kind,title,source_ref,created_at")
    .order("created_at", { ascending: false })
    .limit(k);
  const trimmed = (q ?? "").trim();
  if (trimmed) query = query.ilike("title", `%${trimmed}%`);
  const { data, error } = await query;
  if (error) {
    throw new PolicyError("MUTATION_FAILED", "读取操作记录失败", 500, causeOf(error));
  }
  const items: HistoryItemAll[] = (data ?? []).map((r: any) => ({ ...r, user_email: null }));

  // 邮箱归属映射（失败不阻断——归属显示为 user_id 前缀即可）。
  try {
    const { data: ud } = await authAdmin.listUsers({ page: 1, perPage: 1000 });
    const emailById = new Map((ud?.users ?? []).map((u) => [u.id, u.email ?? null]));
    for (const it of items) it.user_email = emailById.get(it.user_id) ?? null;
  } catch (e) {
    logDiagnostic(correlationId ?? null, redact(`history email mapping failed: ${causeOf(e)}`));
  }

  // 读必审计（fail-closed）：审计失败 ⇒ 不把数据交给调用方。
  await insertAudit(client, {
    event_type: "owner_data_read",
    actor: actor.userId,
    subject_user_id: null,
    purpose_code: "history_browse_all",
    detail: { q: trimmed || null, count: items.length, correlation_id: correlationId ?? null },
  });

  return items;
}

/** 请求作用域包装：服务角色句柄仅在本模块内构造（checker N1）。 */
export async function listAllHistory(actor: Actor, q?: string | null, correlationId?: string | null): Promise<HistoryItemAll[]> {
  const admin = supabaseAdmin();
  return listAllHistoryWith(admin, admin.auth.admin as unknown as AuthAdminLike, actor, q, correlationId);
}

export async function listRecentUsageEventsWithEmailsWith(
  client: any,
  authAdmin: Pick<AuthAdminLike, "listUsers">,
  actor: Actor,
  purposeCode: string,
  correlationId?: string | null,
  limit = 100,
): Promise<UsageEventRowWithEmail[]> {
  if (actor.role !== "admin") {
    throw new PolicyError("DENY_OWNER_TO_OWNER", "仅 admin 可查看全量活动记录", 403);
  }
  if (!purposeCode.trim()) throw new PolicyError("PURPOSE_REQUIRED", "查看活动记录必须提供目的", 400);
  const { data, error } = await client
    .from("usage_events")
    .select("id,user_id,event_kind,route,http_method,resource_type,resource_id,created_at")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 200));
  if (error) throw new PolicyError("MUTATION_FAILED", "读取活动记录失败", 500, causeOf(error));

  const rows: UsageEventRowWithEmail[] = (data ?? []).map((row: any) => ({ ...row, user_email: null }));
  try {
    const { data: users } = await authAdmin.listUsers({ page: 1, perPage: 1000 });
    const emailById = new Map((users?.users ?? []).map((user) => [user.id, user.email ?? null]));
    for (const row of rows) row.user_email = emailById.get(row.user_id) ?? null;
  } catch (error) {
    logDiagnostic(correlationId ?? null, redact(`activity email mapping failed: ${causeOf(error)}`));
  }

  await insertAudit(client, {
    event_type: "usage_activity_read",
    actor: actor.userId,
    subject_user_id: null,
    purpose_code: purposeCode,
    detail: { count: rows.length, correlation_id: correlationId ?? null },
  });
  return rows;
}

export async function listRecentUsageEventsWithEmails(
  actor: Actor,
  purposeCode: string,
  correlationId?: string | null,
  limit = 100,
): Promise<UsageEventRowWithEmail[]> {
  const admin = supabaseAdmin();
  return listRecentUsageEventsWithEmailsWith(
    admin,
    admin.auth.admin as unknown as AuthAdminLike,
    actor,
    purposeCode,
    correlationId,
    limit,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 用户列表（带邮箱归属）：admin 控制台展示用。邮箱映射失败降级 null，不阻断列表。
// ─────────────────────────────────────────────────────────────────────────────

export type UserRowWithEmail = UserRow & { email: string | null };

export async function listUsersWithEmailsWith(
  client: any,
  authAdmin: Pick<AuthAdminLike, "listUsers">,
): Promise<UserRowWithEmail[]> {
  const rows = await listUsersWith(client);
  const out: UserRowWithEmail[] = rows.map((r) => ({ ...r, email: null }));
  try {
    const { data } = await authAdmin.listUsers({ page: 1, perPage: 1000 });
    const emailById = new Map((data?.users ?? []).map((u) => [u.id, u.email ?? null]));
    for (const r of out) r.email = emailById.get(r.id) ?? null;
  } catch (e) {
    logDiagnostic(null, redact(`listUsers email mapping failed: ${causeOf(e)}`));
  }
  return out;
}

/** 请求作用域包装：服务角色句柄仅在本模块内构造（checker N1）。 */
export async function listUsersWithEmails(): Promise<UserRowWithEmail[]> {
  const admin = supabaseAdmin();
  return listUsersWithEmailsWith(admin, admin.auth.admin as unknown as AuthAdminLike);
}
