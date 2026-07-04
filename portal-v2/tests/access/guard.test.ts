import { describe, expect, it } from "vitest";
import { resolveUserWith, assertEntitledWith, AccessError } from "@/lib/auth-server";
import type { EntitlementRow } from "@/lib/access/entitlements";

// 假 Supabase 客户端：可编程 auth.getUser 与 profiles 查询。
function fakeClient(opts: { userId?: string | null; tier?: string; role?: string }) {
  return {
    auth: { getUser: async () => ({ data: { user: opts.userId ? { id: opts.userId } : null }, error: null }) },
    from(table: string) {
      return {
        select: () => ({
          eq: () => ({
            single: async () =>
              table === "profiles"
                ? { data: opts.userId ? { tier: opts.tier ?? "free", role: opts.role ?? "user" } : null, error: null }
                : { data: null, error: null },
          }),
        }),
      };
    },
  } as any;
}

describe("resolveUserWith", () => {
  it("有会话 → 返回 {id,tier,role}", async () => {
    const u = await resolveUserWith(fakeClient({ userId: "u1", tier: "pro", role: "user" }));
    expect(u).toEqual({ id: "u1", tier: "pro", role: "user" });
  });
  it("无会话 → null", async () => {
    expect(await resolveUserWith(fakeClient({ userId: null }))).toBeNull();
  });
});

describe("assertEntitledWith", () => {
  const rows: EntitlementRow[] = [
    { tier: "free", resource_kind: "model", resource_id: "dcf" },
    { tier: "pro", resource_kind: "model", resource_id: "*" },
  ];
  it("free 允许 model:dcf", async () => {
    const u = await assertEntitledWith(fakeClient({ userId: "u1", tier: "free" }), rows, "model", "dcf");
    expect(u.id).toBe("u1");
  });
  it("free 拒绝 model:pitch → AccessError 403", async () => {
    await expect(assertEntitledWith(fakeClient({ userId: "u1", tier: "free" }), rows, "model", "pitch"))
      .rejects.toMatchObject({ status: 403 });
  });
  it("未登录 → AccessError 401", async () => {
    await expect(assertEntitledWith(fakeClient({ userId: null }), rows, "model", "dcf"))
      .rejects.toMatchObject({ status: 401 });
  });
});
