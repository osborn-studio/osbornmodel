import { describe, expect, it, vi } from "vitest";
import { fakeAdminStore } from "./fake-supabase";
import {
  validatePlan,
  approveRegistrationWith,
  rejectRegistrationWith,
  grantWith,
  revokeWith,
  inspectOwnerDataWith,
  listUsersWith,
  PolicyError,
  OWNER_RECORD_CLASSES,
  type PolicyContext,
  type PolicyOp,
} from "@/lib/access/policy-service";

// 合成 ID（零真实用户）。actor = 一个持 access.manage 的 Owner（role 'owner'），
// adminUserId = 不可变单例 admin。二者不同，便于把 DENY_ADMIN_TARGET 与 DENY_SELF 分离验证。
const ADMIN = "admin-root";
const OWNER_A = "owner-A";
const OWNER_B = "owner-B";

function mgrCtx(over: Partial<PolicyContext> = {}): PolicyContext {
  return { actor: { userId: OWNER_A, role: "owner" }, adminUserId: ADMIN, correlationId: "corr-1", ...over };
}
function adminCtx(over: Partial<PolicyContext> = {}): PolicyContext {
  return { actor: { userId: ADMIN, role: "admin" }, adminUserId: ADMIN, correlationId: "corr-1", ...over };
}

function seeded() {
  return fakeAdminStore({
    profiles: [
      { id: ADMIN, role: "admin", status: "active", tier: "pro", created_at: "2026-01-01" },
      { id: OWNER_A, role: "owner", status: "active", tier: "pro", created_at: "2026-02-01" },
      { id: OWNER_B, role: "owner", status: "pending", tier: "free", created_at: "2026-03-01" },
    ],
    access_grants: [{ id: "g-existing", subject_user_id: OWNER_B, resource_kind: "model", resource_id: "msm", effect: "allow" }],
    usage: [{ user_id: OWNER_B, period: "2026-07-12", searches: 3, computes: 1 }],
    memory_items: [{ id: "m1", user_id: OWNER_B, kind: "model_run", title: "MSM run" }],
  });
}

// ───────────────────────── AC-A07 partial: validatePlan denylist（逐条拒绝）─────────────────────────
describe("AC-A07 validatePlan denylist — each rule rejects", () => {
  it("(i) admin-singleton target → DENY_ADMIN_TARGET", () => {
    const op: PolicyOp = { kind: "grant", targetUserId: ADMIN, resourceKind: "model", resourceId: "msm" };
    expect(() => validatePlan(op, mgrCtx())).toThrow(PolicyError);
    try { validatePlan(op, mgrCtx()); } catch (e) { expect((e as PolicyError).code).toBe("DENY_ADMIN_TARGET"); }
  });

  it("(ii) self-affecting → DENY_SELF", () => {
    const op: PolicyOp = { kind: "approve", targetUserId: OWNER_A };
    try { validatePlan(op, mgrCtx()); throw new Error("should have thrown"); }
    catch (e) { expect((e as PolicyError).code).toBe("DENY_SELF"); }
  });

  it("(v) admin demote/transfer (op carries role=admin) → DENY_ADMIN_TRANSFER", () => {
    const op = { kind: "grant", targetUserId: OWNER_B, resourceKind: "skill", resourceId: "model.run", role: "admin" } as unknown as PolicyOp;
    try { validatePlan(op, mgrCtx()); throw new Error("should have thrown"); }
    catch (e) { expect((e as PolicyError).code).toBe("DENY_ADMIN_TRANSFER"); }
  });

  it("(iv) bulk/wildcard resourceId '*' → DENY_WILDCARD", () => {
    const op: PolicyOp = { kind: "grant", targetUserId: OWNER_B, resourceKind: "model", resourceId: "*" };
    try { validatePlan(op, mgrCtx()); throw new Error("should have thrown"); }
    catch (e) { expect((e as PolicyError).code).toBe("DENY_WILDCARD"); }
  });

  it("(iv) category-kind grant → DENY_WILDCARD", () => {
    const op: PolicyOp = { kind: "grant", targetUserId: OWNER_B, resourceKind: "model_category", resourceId: "all-models" };
    try { validatePlan(op, mgrCtx()); throw new Error("should have thrown"); }
    catch (e) { expect((e as PolicyError).code).toBe("DENY_WILDCARD"); }
  });

  it("allows an ordinary model/skill grant (control)", () => {
    expect(() => validatePlan({ kind: "grant", targetUserId: OWNER_B, resourceKind: "model", resourceId: "msm" }, mgrCtx())).not.toThrow();
    expect(() => validatePlan({ kind: "grant", targetUserId: OWNER_B, resourceKind: "skill", resourceId: "model.run" }, mgrCtx())).not.toThrow();
  });
});

// ───────────────────────── AC-A09 grant/revoke transactional + immutable audit ─────────────────────────
describe("AC-A09 grant/revoke transactional + immutable audit", () => {
  it("grant: 授权行 + 审计行同时落库，返回审计 id", async () => {
    const s = seeded();
    const id = await grantWith(s.client, { targetUserId: OWNER_B, resourceKind: "model", resourceId: "blth-dcf" }, mgrCtx());
    expect(id).toMatch(/^evt-/);
    const g = s.tables.access_grants.find((r) => r.subject_user_id === OWNER_B && r.resource_id === "blth-dcf");
    expect(g).toBeTruthy();
    expect(g!.origin).toBe("admin_api");
    expect(g!.granted_by).toBe(OWNER_A);
    const audit = s.tables.admin_audit_events.find((r) => r.id === id);
    expect(audit).toMatchObject({ event_type: "grant_created", actor: OWNER_A, subject_user_id: OWNER_B });
    expect(audit!.detail).toMatchObject({ resource_id: "blth-dcf", correlation_id: "corr-1" });
  });

  it("grant: 审计写失败 → 补偿（授权行不落库）+ 抛 AUDIT_WRITE_FAILED（best-effort 补偿）", async () => {
    const s = seeded();
    s.breakAudit();
    await expect(
      grantWith(s.client, { targetUserId: OWNER_B, resourceKind: "model", resourceId: "blth-dcf" }, mgrCtx()),
    ).rejects.toMatchObject({ code: "AUDIT_WRITE_FAILED" });
    const g = s.tables.access_grants.find((r) => r.resource_id === "blth-dcf");
    expect(g).toBeUndefined(); // 已补偿回滚
    expect(s.tables.admin_audit_events.length).toBe(0);
  });

  it("revoke: 移除授权行 + 追加审计行", async () => {
    const s = seeded();
    const id = await revokeWith(s.client, { targetUserId: OWNER_B, resourceKind: "model", resourceId: "msm" }, mgrCtx());
    expect(s.tables.access_grants.find((r) => r.subject_user_id === OWNER_B && r.resource_id === "msm")).toBeUndefined();
    expect(s.tables.admin_audit_events.find((r) => r.id === id)?.event_type).toBe("grant_revoked");
  });

  it("revoke: 审计写失败 → 补偿（被撤销的授权行复原）", async () => {
    const s = seeded();
    s.breakAudit();
    await expect(
      revokeWith(s.client, { targetUserId: OWNER_B, resourceKind: "model", resourceId: "msm" }, mgrCtx()),
    ).rejects.toMatchObject({ code: "AUDIT_WRITE_FAILED" });
    expect(s.tables.access_grants.find((r) => r.subject_user_id === OWNER_B && r.resource_id === "msm")).toBeTruthy();
  });

  it("审计只增不改：多次变更后审计行单调增长，从不被 update/delete", async () => {
    const s = seeded();
    await grantWith(s.client, { targetUserId: OWNER_B, resourceKind: "model", resourceId: "blth-dcf" }, mgrCtx());
    const afterOne = s.tables.admin_audit_events.length;
    await revokeWith(s.client, { targetUserId: OWNER_B, resourceKind: "model", resourceId: "msm" }, mgrCtx());
    expect(s.tables.admin_audit_events.length).toBe(afterOne + 1);
  });
});

// ───────────────────────── B1 privileged-skill count cap (≤2 holders) ─────────────────────────
describe("B1 privileged-skill count cap", () => {
  const CAP = "access.manage";

  it("1st + 2nd holder granted OK; 3rd distinct holder → DENY_PRIVILEGED_SKILL_CAP", async () => {
    const s = fakeAdminStore({
      profiles: [{ id: ADMIN, role: "admin", status: "active" }],
      access_grants: [],
    });
    // 第 1 个持有者
    await grantWith(s.client, { targetUserId: "u1", resourceKind: "skill", resourceId: CAP }, adminCtx());
    // 第 2 个持有者
    await grantWith(s.client, { targetUserId: "u2", resourceKind: "skill", resourceId: CAP }, adminCtx());
    expect(s.tables.access_grants.filter((g) => g.resource_id === CAP && g.effect === "allow").length).toBe(2);
    // 第 3 个不同持有者 → 拒绝
    await expect(
      grantWith(s.client, { targetUserId: "u3", resourceKind: "skill", resourceId: CAP }, adminCtx()),
    ).rejects.toMatchObject({ code: "DENY_PRIVILEGED_SKILL_CAP" });
  });

  it("re-grant to an existing holder is idempotent-allowed (不占新增额度)", async () => {
    const s = fakeAdminStore({
      profiles: [{ id: ADMIN, role: "admin", status: "active" }],
      access_grants: [
        { id: "g1", subject_user_id: "u1", resource_kind: "skill", resource_id: CAP, effect: "allow" },
        { id: "g2", subject_user_id: "u2", resource_kind: "skill", resource_id: CAP, effect: "allow" },
      ],
    });
    // 已达上限，但目标已是持有者 → 允许（幂等）
    const id = await grantWith(s.client, { targetUserId: "u1", resourceKind: "skill", resourceId: CAP }, adminCtx());
    expect(id).toMatch(/^evt-/);
  });

  it.each(["access.manage", "audit.read", "run.read_all"])(
    "cap applies to each privileged skill '%s'",
    async (cap) => {
      const s = fakeAdminStore({
        profiles: [{ id: ADMIN, role: "admin", status: "active" }],
        access_grants: [
          { id: "a", subject_user_id: "u1", resource_kind: "skill", resource_id: cap, effect: "allow" },
          { id: "b", subject_user_id: "u2", resource_kind: "skill", resource_id: cap, effect: "allow" },
        ],
      });
      await expect(
        grantWith(s.client, { targetUserId: "u3", resourceKind: "skill", resourceId: cap }, adminCtx()),
      ).rejects.toMatchObject({ code: "DENY_PRIVILEGED_SKILL_CAP" });
    },
  );

  it("N1: 混写大小写的特权能力仍受 cap 约束（'Skill'/'ACCESS.MANAGE'? id 精确，kind 归一）", async () => {
    // kind 'Skill' 归一化为 'skill'；id 'access.manage' 精确匹配特权集合。
    const s = fakeAdminStore({
      profiles: [{ id: ADMIN, role: "admin", status: "active" }],
      access_grants: [
        { id: "a", subject_user_id: "u1", resource_kind: "skill", resource_id: "access.manage", effect: "allow" },
        { id: "b", subject_user_id: "u2", resource_kind: "skill", resource_id: "access.manage", effect: "allow" },
      ],
    });
    await expect(
      grantWith(s.client, { targetUserId: "u3", resourceKind: "  Skill ", resourceId: " access.manage " }, adminCtx()),
    ).rejects.toMatchObject({ code: "DENY_PRIVILEGED_SKILL_CAP" });
  });
});

// ───────────────────────── Item 5: privileged-skill cap concurrency limitation ─────────────────────────
// 这是一个「文档/回归」测试，故意证明 count cap 在并发下【会被突破】（TOCTOU），不是「并发下上限成立」
// 的假通过测试。它锁定「app 层 cap 非强不变量」这一事实：两个并发 grant 各自读到 holders=1 后都写入，
// 产生 3 个持有者。真正的不变量需要 0006 事务型 RPC + DB 约束/锁——这正是 0006 成为硬门槛、且真实
// admin 变更在其落地前必须保持 ACCESS_ADMIN_ENABLED=off 的原因。
describe("Item 5 privileged-skill cap is NOT concurrency-safe (documented TOCTOU)", () => {
  const CAP = "access.manage";
  it("两个并发 grant 各读到 holders=1 后都写入 ⇒ 上限被突破（3 持有者）", async () => {
    const s = fakeAdminStore({
      profiles: [{ id: ADMIN, role: "admin", status: "active" }],
      access_grants: [{ id: "g1", subject_user_id: "u1", resource_kind: "skill", resource_id: CAP, effect: "allow" }],
    });
    // 并发授予给两个新的不同用户：两次 count-then-write 交错，都在写前读到 holders={u1}（size 1）。
    await Promise.all([
      grantWith(s.client, { targetUserId: "u2", resourceKind: "skill", resourceId: CAP }, adminCtx()),
      grantWith(s.client, { targetUserId: "u3", resourceKind: "skill", resourceId: CAP }, adminCtx()),
    ]);
    const holders = new Set(
      s.tables.access_grants.filter((g) => g.resource_id === CAP && g.effect === "allow").map((g) => g.subject_user_id),
    );
    // 断言上限「被突破」——若某天这里变成 2，说明并发安全性已由 0006 兜底，届时应改为强不变量断言。
    expect(holders.size).toBe(3);
    expect([...holders].sort()).toEqual(["u1", "u2", "u3"]);
  });
});

// ───────────────────────── S1 compensation-failure path ─────────────────────────
describe("S1 compensation-failure path (audit fails AND compensate fails)", () => {
  it("grant: 审计失败 + 补偿(delete)失败 → ORPHANED_UNAUDITED_MUTATION + 孤儿标记 + 变更仍在", async () => {
    const s = seeded();
    s.breakAudit();
    s.breakDelete("access_grants");
    await expect(
      grantWith(s.client, { targetUserId: OWNER_B, resourceKind: "model", resourceId: "blth-dcf" }, mgrCtx()),
    ).rejects.toMatchObject({ code: "ORPHANED_UNAUDITED_MUTATION" });
    // 变更已生效且回滚不掉：授权行仍在。
    expect(s.tables.access_grants.find((r) => r.resource_id === "blth-dcf")).toBeTruthy();
    // 尽力写下的孤儿标记（放行）存在，携带两个底层错误。
    const marker = s.tables.admin_audit_events.find((r) => r.event_type === "audit_orphan_detected");
    expect(marker).toBeTruthy();
    expect(marker!.detail).toMatchObject({ orphaned_event: "grant_created" });
    expect(marker!.detail.audit_error).toContain("audit store down");
    expect(marker!.detail.compensate_error).toContain("down");
  });

  it("N2: ORPHANED 底层含密钥 ⇒ 服务端(标记+.causes)保留、诊断日志脱敏、且不静默吞", async () => {
    const SECRET = "eyJsecretABC123";
    const s = seeded();
    s.breakAudit(`insert failed: token=${SECRET}`); // 原始 cause 带假密钥
    s.breakDelete("access_grants");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      let thrown: any;
      await grantWith(s.client, { targetUserId: OWNER_B, resourceKind: "model", resourceId: "blth-dcf" }, mgrCtx()).catch((e) => { thrown = e; });
      // 抛出的是可辨识错误，且 .causes 在服务端保留（用于追溯）。
      expect(thrown.code).toBe("ORPHANED_UNAUDITED_MUTATION");
      expect(thrown.causes.audit).toContain(SECRET);
      // 孤儿标记（服务端内部记录）保留原始 cause。
      const marker = s.tables.admin_audit_events.find((r) => r.event_type === "audit_orphan_detected");
      expect(marker!.detail.audit_error).toContain(SECRET);
      // 诊断日志（logDiagnostic → console.error）已脱敏：绝不含密钥，且带 correlation id。
      const logged = spy.mock.calls.map((c) => String(c[0])).join("\n");
      expect(logged.length).toBeGreaterThan(0);
      expect(logged).not.toContain(SECRET);
      expect(logged).toContain("[redacted");
      expect(logged).toContain("corr-1");
    } finally {
      spy.mockRestore();
    }
  });
});

// ───────────────────────── approve/reject transactional ─────────────────────────
describe("approve/reject registration transactional + audited", () => {
  it("approve: status→active + 审计", async () => {
    const s = seeded();
    const id = await approveRegistrationWith(s.client, OWNER_B, mgrCtx());
    expect(s.tables.profiles.find((p) => p.id === OWNER_B)!.status).toBe("active");
    expect(s.tables.admin_audit_events.find((r) => r.id === id)?.event_type).toBe("registration_approved");
  });

  it("reject: 审计失败 → 补偿（status 复原为 pending）", async () => {
    const s = seeded();
    s.breakAudit();
    await expect(rejectRegistrationWith(s.client, OWNER_B, mgrCtx())).rejects.toMatchObject({ code: "AUDIT_WRITE_FAILED" });
    expect(s.tables.profiles.find((p) => p.id === OWNER_B)!.status).toBe("pending");
  });
});

// ───────────────────────── AC-A11 admin reads all owner data ─────────────────────────
describe("AC-A11 admin reads all owner data", () => {
  it("inspectOwnerData（admin）→ 返回 registration/permissions/usage/runs 四类", async () => {
    const s = seeded();
    const res = await inspectOwnerDataWith(s.client, OWNER_B, "support_investigation", adminCtx());
    expect(res.data.registration).toMatchObject({ id: OWNER_B, status: "pending" });
    expect(res.data.permissions.length).toBe(1);
    expect(res.data.usage.length).toBe(1);
    expect(res.data.runs.length).toBe(1);
    expect(res.recordClasses).toEqual([...OWNER_RECORD_CLASSES]);
  });
});

// ───────────────────────── AC-A12 every read audited + owner-to-owner denied ─────────────────────────
describe("AC-A12 every admin read audited + owner-to-owner denied", () => {
  it("每次读取写一条审计行（actor/target/purpose/record_classes/correlation_id）", async () => {
    const s = seeded();
    const res = await inspectOwnerDataWith(s.client, OWNER_B, "support_investigation", adminCtx({ correlationId: "corr-xyz" }));
    const audit = s.tables.admin_audit_events.find((r) => r.id === res.auditEventId)!;
    expect(audit).toMatchObject({ event_type: "owner_data_inspected", actor: ADMIN, subject_user_id: OWNER_B, purpose_code: "support_investigation" });
    expect(audit.detail).toMatchObject({ record_classes: [...OWNER_RECORD_CLASSES], correlation_id: "corr-xyz" });
  });

  it("owner-to-owner（actor role=owner）→ DENY_OWNER_TO_OWNER，且不写审计、不返回数据", async () => {
    const s = seeded();
    await expect(
      inspectOwnerDataWith(s.client, OWNER_B, "curiosity", mgrCtx()),
    ).rejects.toMatchObject({ code: "DENY_OWNER_TO_OWNER" });
    expect(s.tables.admin_audit_events.length).toBe(0);
  });

  it("缺 purpose → PURPOSE_REQUIRED（不写审计）", async () => {
    const s = seeded();
    await expect(inspectOwnerDataWith(s.client, OWNER_B, "", adminCtx())).rejects.toMatchObject({ code: "PURPOSE_REQUIRED" });
    expect(s.tables.admin_audit_events.length).toBe(0);
  });

  it("审计写失败 → 抛错，不把未审计的读交给调用方", async () => {
    const s = seeded();
    s.breakAudit();
    await expect(inspectOwnerDataWith(s.client, OWNER_B, "support", adminCtx())).rejects.toMatchObject({ code: "AUDIT_WRITE_FAILED" });
  });
});

describe("listUsersWith", () => {
  it("返回全部 profiles，按 created_at 排序", async () => {
    const s = seeded();
    const users = await listUsersWith(s.client);
    expect(users.map((u) => u.id)).toEqual([ADMIN, OWNER_A, OWNER_B]);
  });
});
