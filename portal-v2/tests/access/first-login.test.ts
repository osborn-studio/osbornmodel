import { describe, expect, it } from "vitest";
import { provisionFirstLoginWith, type AuthAdminLike } from "@/lib/access/policy-service";
import { DEFAULT_PASSWORD } from "@/lib/access/feature-flags";

// 首次登录即开户（owner 决策 2026-07-12）：hermetic 单测，窄注入 AuthAdminLike 假实现。

interface FakeUser {
  id: string;
  email: string;
  last_sign_in_at?: string | null;
}

function fakeAuthAdmin(users: FakeUser[] = [], opts: { failList?: boolean; failCreate?: boolean; failUpdate?: boolean } = {}) {
  const calls: Record<string, any[]> = {};
  const rec = (k: string, ...a: any[]) => { (calls[k] ??= []).push(a); };
  const admin: AuthAdminLike = {
    async listUsers(p) {
      rec("listUsers", p);
      if (opts.failList) return { data: null, error: { message: "list down" } };
      return { data: { users }, error: null };
    },
    async createUser(attrs) {
      rec("createUser", attrs);
      if (opts.failCreate) return { data: null, error: { message: "create down" } };
      users.push({ id: `u-${users.length + 1}`, email: attrs.email, last_sign_in_at: null });
      return { data: {}, error: null };
    },
    async updateUserById(id, attrs) {
      rec("updateUserById", id, attrs);
      if (opts.failUpdate) return { data: null, error: { message: "update down" } };
      return { data: {}, error: null };
    },
  };
  return { admin, calls, users };
}

describe("provisionFirstLogin（首次登录即开户）", () => {
  it("新邮箱：用默认密码创建 + email_confirm=true（免邮箱验证）", async () => {
    const f = fakeAuthAdmin([]);
    const ok = await provisionFirstLoginWith(f.admin, "New.User@Example.com", DEFAULT_PASSWORD);
    expect(ok).toBe(true);
    expect(f.calls.createUser?.[0]?.[0]).toEqual({ email: "new.user@example.com", password: DEFAULT_PASSWORD, email_confirm: true });
  });

  it("已存在但从未登录（如注册后未验证邮箱）：重置为默认密码并确认邮箱", async () => {
    const f = fakeAuthAdmin([{ id: "u-9", email: "ghost@example.com", last_sign_in_at: null }]);
    const ok = await provisionFirstLoginWith(f.admin, "ghost@example.com", DEFAULT_PASSWORD);
    expect(ok).toBe(true);
    expect(f.calls.updateUserById?.[0]).toEqual(["u-9", { password: DEFAULT_PASSWORD, email_confirm: true }]);
    expect(f.calls.createUser).toBeUndefined();
  });

  it("已登录过的账号：绝不重置（防默认密码接管），返回 false", async () => {
    const f = fakeAuthAdmin([{ id: "u-1", email: "veteran@example.com", last_sign_in_at: "2026-07-05T00:00:00Z" }]);
    const ok = await provisionFirstLoginWith(f.admin, "veteran@example.com", DEFAULT_PASSWORD);
    expect(ok).toBe(false);
    expect(f.calls.updateUserById).toBeUndefined();
    expect(f.calls.createUser).toBeUndefined();
  });

  it("非法邮箱：直接 false，不触任何 admin 调用", async () => {
    const f = fakeAuthAdmin([]);
    for (const bad of ["", "not-an-email", "a@b", "a b@c.com"]) {
      expect(await provisionFirstLoginWith(f.admin, bad, DEFAULT_PASSWORD)).toBe(false);
    }
    expect(f.calls.listUsers).toBeUndefined();
  });

  it("底层失败（list/create/update 任一）：吞掉并返回 false", async () => {
    expect(await provisionFirstLoginWith(fakeAuthAdmin([], { failList: true }).admin, "a@b.com", DEFAULT_PASSWORD)).toBe(false);
    expect(await provisionFirstLoginWith(fakeAuthAdmin([], { failCreate: true }).admin, "a@b.com", DEFAULT_PASSWORD)).toBe(false);
    expect(
      await provisionFirstLoginWith(
        fakeAuthAdmin([{ id: "u", email: "a@b.com", last_sign_in_at: null }], { failUpdate: true }).admin,
        "a@b.com",
        DEFAULT_PASSWORD,
      ),
    ).toBe(false);
  });

  it("邮箱大小写不敏感匹配既有账号", async () => {
    const f = fakeAuthAdmin([{ id: "u-2", email: "Mixed.Case@Example.COM", last_sign_in_at: null }]);
    const ok = await provisionFirstLoginWith(f.admin, "mixed.case@example.com", DEFAULT_PASSWORD);
    expect(ok).toBe(true);
    expect(f.calls.updateUserById?.[0]?.[0]).toBe("u-2");
  });
});
