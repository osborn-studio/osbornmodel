import { describe, expect, it } from "vitest";
import { resolveUserWith, assertEntitledWith, assertSkillWith } from "@/lib/auth-server";
import type { AccessGrant } from "@/lib/access/authz";

// 假 Supabase 客户端：可编程 auth.getUser 与 profiles(single) 查询。
function fakeClient(opts: { userId?: string | null; tier?: string; role?: string | null; status?: string; noProfile?: boolean }) {
  return {
    auth: { getUser: async () => ({ data: { user: opts.userId ? { id: opts.userId } : null }, error: null }) },
    from(table: string) {
      return {
        select: () => ({
          eq: () => ({
            single: async () =>
              table === "profiles" && opts.userId && !opts.noProfile
                ? { data: { tier: opts.tier ?? "free", role: opts.role ?? null, status: opts.status ?? "active" }, error: null }
                : { data: null, error: null },
          }),
        }),
      };
    },
  } as any;
}

describe("resolveUserWith", () => {
  it("有会话+profile → 返回 {id,tier,role,status}", async () => {
    const u = await resolveUserWith(fakeClient({ userId: "u1", tier: "pro", role: "owner", status: "active" }));
    expect(u).toEqual({ id: "u1", tier: "pro", role: "owner", status: "active" });
  });
  it("无会话 → null", async () => {
    expect(await resolveUserWith(fakeClient({ userId: null }))).toBeNull();
  });
  it("有会话但 profile 缺失 → pending/deny，绝不放行默认（checker N4）", async () => {
    const u = await resolveUserWith(fakeClient({ userId: "u1", noProfile: true }));
    expect(u).toEqual({ id: "u1", tier: "free", role: null, status: "pending" });
  });
});

describe("assertEntitledWith (grant 引擎)", () => {
  const grants: AccessGrant[] = [{ resourceKind: "model", resourceId: "blth-dcf", effect: "allow" }];

  it("active + 命中 grant → 放行", async () => {
    const u = await assertEntitledWith(fakeClient({ userId: "u1", status: "active" }), grants, "model", "blth-dcf");
    expect(u.id).toBe("u1");
  });
  it("active + 无 grant → AccessError 403", async () => {
    await expect(assertEntitledWith(fakeClient({ userId: "u1", status: "active" }), grants, "model", "msm"))
      .rejects.toMatchObject({ status: 403 });
  });
  it("pending（即便有 grant）→ AccessError 403", async () => {
    await expect(assertEntitledWith(fakeClient({ userId: "u1", status: "pending" }), grants, "model", "blth-dcf"))
      .rejects.toMatchObject({ status: 403 });
  });
  it("未登录 → AccessError 401", async () => {
    await expect(assertEntitledWith(fakeClient({ userId: null }), grants, "model", "blth-dcf"))
      .rejects.toMatchObject({ status: 401 });
  });
});

describe("assertSkillWith", () => {
  it("命中 skill grant → 放行", async () => {
    const grants: AccessGrant[] = [{ resourceKind: "skill", resourceId: "access.manage", effect: "allow" }];
    const u = await assertSkillWith(fakeClient({ userId: "u1", status: "active" }), grants, "access.manage");
    expect(u.id).toBe("u1");
  });
  it("缺 skill grant → 403", async () => {
    await expect(assertSkillWith(fakeClient({ userId: "u1", status: "active" }), [], "audit.read"))
      .rejects.toMatchObject({ status: 403 });
  });
});
