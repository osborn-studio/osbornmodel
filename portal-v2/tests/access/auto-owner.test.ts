import { describe, expect, it } from "vitest";
import { autoPromoteEarlyOwnerWith, OWNER_BASE_GRANTS } from "@/lib/access/policy-service";
import { fakeAdminStore } from "./fake-supabase";

// 首批席位自动 Owner（owner 决策 2026-07-12）：fail-closed 开关 + 幂等边界 + 补偿回滚。
// 全部 hermetic：内存假 service-role client、合成 ID。

const STAGE_ON = { id: "sp-1", stage: "internal_beta", config: { auto_owner_slots: 3 }, policy_revision: 2 };
const pending = (id: string) => ({ id, status: "pending", role: null, tier: "free" });
const owner = (id: string) => ({ id, status: "active", role: "owner", tier: "free" });
const admin = (id: string) => ({ id, status: "active", role: "admin", tier: "admin" });

describe("autoPromoteEarlyOwner（首批席位自动 Owner）", () => {
  it("席位有空缺：pending 新用户被提升为 active owner + 基础授权 + 审计", async () => {
    const store = fakeAdminStore({
      profiles: [admin("root"), pending("u1")],
      access_stage_policies: [STAGE_ON],
    });
    const ok = await autoPromoteEarlyOwnerWith(store.client, "u1", "cid-1");
    expect(ok).toBe(true);
    const p = store.tables.profiles.find((r) => r.id === "u1")!;
    expect(p.role).toBe("owner");
    expect(p.status).toBe("active");
    // 基础授权矩阵逐条落库（origin=auto_owner）。
    const grants = store.tables.access_grants.filter((g) => g.subject_user_id === "u1");
    expect(grants.map((g) => `${g.resource_kind}:${g.resource_id}`).sort()).toEqual(
      OWNER_BASE_GRANTS.map((g) => `${g.resource_kind}:${g.resource_id}`).sort(),
    );
    expect(grants.every((g) => g.effect === "allow" && g.origin === "auto_owner")).toBe(true);
    // 审计行：event_type/purpose_code/主体 = 本人。
    const evt = store.tables.admin_audit_events.find((e) => e.event_type === "auto_owner_promotion")!;
    expect(evt.subject_user_id).toBe("u1");
    expect(evt.purpose_code).toBe("auto_owner_slot");
    expect(evt.detail.slots).toBe(3);
  });

  it("特权 skill 绝不经自动席位授予（access.manage/audit.read/run.read_all 不在基础矩阵）", () => {
    const ids = OWNER_BASE_GRANTS.filter((g) => g.resource_kind === "skill").map((g) => g.resource_id);
    for (const privileged of ["access.manage", "audit.read", "run.read_all"]) {
      expect(ids).not.toContain(privileged);
    }
  });

  it("席位已满（owner 数 ≥ slots）：不提升、无写入", async () => {
    const store = fakeAdminStore({
      profiles: [admin("root"), owner("o1"), owner("o2"), owner("o3"), pending("u4")],
      access_stage_policies: [STAGE_ON],
    });
    const ok = await autoPromoteEarlyOwnerWith(store.client, "u4");
    expect(ok).toBe(false);
    expect(store.tables.profiles.find((r) => r.id === "u4")!.status).toBe("pending");
    expect(store.tables.access_grants).toHaveLength(0);
    expect(store.tables.admin_audit_events).toHaveLength(0);
  });

  it("无 stage policy 行 ⇒ 关闭（fail-closed）", async () => {
    const store = fakeAdminStore({ profiles: [pending("u1")] });
    expect(await autoPromoteEarlyOwnerWith(store.client, "u1")).toBe(false);
    expect(store.tables.profiles.find((r) => r.id === "u1")!.status).toBe("pending");
  });

  it("auto_owner_slots 缺失或为 0 ⇒ 关闭", async () => {
    for (const config of [{}, { auto_owner_slots: 0 }, { auto_owner_slots: -1 }, { auto_owner_slots: "x" }]) {
      const store = fakeAdminStore({
        profiles: [pending("u1")],
        access_stage_policies: [{ id: "sp", stage: "internal_beta", config, policy_revision: 1 }],
      });
      expect(await autoPromoteEarlyOwnerWith(store.client, "u1")).toBe(false);
    }
  });

  it("admin 永不被触碰；已激活 owner 幂等跳过", async () => {
    const store = fakeAdminStore({
      profiles: [admin("root"), owner("o1")],
      access_stage_policies: [STAGE_ON],
    });
    expect(await autoPromoteEarlyOwnerWith(store.client, "root")).toBe(false);
    expect(await autoPromoteEarlyOwnerWith(store.client, "o1")).toBe(false);
    expect(store.tables.profiles.find((r) => r.id === "root")!.role).toBe("admin");
    expect(store.tables.profiles.find((r) => r.id === "o1")!.role).toBe("owner");
    expect(store.tables.access_grants).toHaveLength(0);
  });

  it("disabled/rejected 用户不提升（status 非 pending 一律不动）", async () => {
    const store = fakeAdminStore({
      profiles: [{ id: "bad", status: "disabled", role: null, tier: "free" }],
      access_stage_policies: [STAGE_ON],
    });
    expect(await autoPromoteEarlyOwnerWith(store.client, "bad")).toBe(false);
    expect(store.tables.profiles.find((r) => r.id === "bad")!.status).toBe("disabled");
  });

  it("审计写失败 ⇒ 提升被补偿回滚（回到 pending/无角色），返回 false，不留 grants", async () => {
    const store = fakeAdminStore({
      profiles: [pending("u1")],
      access_stage_policies: [STAGE_ON],
    });
    store.breakAudit();
    const ok = await autoPromoteEarlyOwnerWith(store.client, "u1", "cid-x");
    expect(ok).toBe(false);
    const p = store.tables.profiles.find((r) => r.id === "u1")!;
    expect(p.status).toBe("pending");
    expect(p.role).toBeNull();
    expect(store.tables.access_grants).toHaveLength(0);
  });

  it("未知用户（无 profile 行）⇒ false", async () => {
    const store = fakeAdminStore({ access_stage_policies: [STAGE_ON] });
    expect(await autoPromoteEarlyOwnerWith(store.client, "ghost")).toBe(false);
  });
});
