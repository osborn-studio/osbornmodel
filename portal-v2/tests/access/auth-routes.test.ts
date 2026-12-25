import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { fakeSupabase, type FakeClientOpts } from "./fake-supabase";
import { lifecycleMessage } from "@/lib/access/gate";

// 用一个可变 holder 注入每个测试各自的假 client；routes 全部经由 supabaseServer() 取 client。
let nextClient: any = fakeSupabase();
vi.mock("@/lib/supabase/server", () => ({
  supabaseServer: async () => nextClient,
}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: vi.fn(() => { throw new Error("登录不得使用 service-role 客户端"); }),
}));
import { supabaseAdmin } from "@/lib/supabase/admin";

import { POST as register } from "@/app/api/auth/register/route";
import { POST as recover } from "@/app/api/auth/recover/route";
import { POST as reset } from "@/app/api/auth/reset/route";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as callback } from "@/app/auth/callback/route";
import { GET as confirmInvite } from "@/app/auth/confirm/route";

function setClient(opts: FakeClientOpts) { nextClient = fakeSupabase(opts); }
function jsonReq(url: string, body: unknown) {
  return new NextRequest(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
async function readBody(res: Response) { return { status: res.status, text: await res.clone().text() }; }

const ENTITLEMENT_DENYLIST = ["需要更高权限", "升级", "upgrade", "更高权限"];
const collected: { label: string; body: string }[] = [];
function assertNoEntitlementLeak(label: string, body: string) {
  collected.push({ label, body });
  for (const bad of ENTITLEMENT_DENYLIST) expect(body, `${label} 含 entitlement 文案 "${bad}"`).not.toContain(bad);
}

beforeEach(() => {
  setClient({});
  vi.mocked(supabaseAdmin).mockClear();
  collected.length = 0;
});

// ───────────────────────── AC-A01 认证矩阵 ─────────────────────────
describe("AC-A01 auth matrix", () => {
  it("register 新邮箱 → 中性 200", async () => {
    setClient({ signUp: { data: { user: { id: "synthetic-new" } }, error: null } });
    const res = await register(jsonReq("http://x/api/auth/register", { email: "a@b.com", password: "secret1" }));
    expect(res.status).toBe(200);
  });

  it.each(["", "123", "12345678"])("register 密码 %j → 400，不调用 signUp", async (password) => {
    const calls: Record<string, unknown[]> = {};
    setClient({ calls });
    const res = await register(jsonReq("http://x/api/auth/register", { email: "a@b.com", password }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "邮箱或密码格式不正确", code: "INVALID_REQUEST" });
    expect(calls.signUp).toBeUndefined();
  });

  it.each(["", "123", "12345678"])("reset 密码 %j → 400，不调用 updateUser", async (password) => {
    const calls: Record<string, unknown[]> = {};
    setClient({ calls, userId: "u1" });
    const res = await reset(jsonReq("http://x/api/auth/reset", { password }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "密码长度不足", code: "INVALID_REQUEST" });
    expect(calls.updateUser).toBeUndefined();
  });

  it("login 成功 → 200 ok", async () => {
    setClient({ userId: "u1", signIn: { data: { user: { id: "u1", email: "u1@example.test" } }, error: null } });
    const res = await login(jsonReq("http://x/api/auth/login", { email: "a@b.com", password: "secret1" }));
    const b = await readBody(res);
    expect(b.status).toBe(200);
    expect(JSON.parse(b.text).ok).toBe(true);
  });

  it("login 未知邮箱 + 12345678 → 仅尝试一次，返回 401，不调用 service-role", async () => {
    const calls: Record<string, unknown[]> = {};
    setClient({ calls, signIn: { data: {}, error: { status: 400, message: "Invalid login credentials" } } });
    const credentials = { email: "fresh@example.com", password: "12345678" };
    const res = await login(jsonReq("http://x/api/auth/login", credentials));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "邮箱或密码错误", code: "INVALID_CREDENTIALS" });
    expect(calls.signInWithPassword).toEqual([[credentials]]);
    expect(supabaseAdmin).not.toHaveBeenCalled();
  });

  it.each(["12345678", "x"])("login 待审批账号使用原密码 %j → 200，不调用 service-role", async (password) => {
    const calls: Record<string, unknown[]> = {};
    setClient({ calls, userId: "u1", profile: { status: "pending" } });
    const credentials = { email: "u1@example.test", password };
    const res = await login(jsonReq("http://x/api/auth/login", credentials));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, user: credentials.email });
    expect(calls.signInWithPassword).toEqual([[credentials]]);
    expect(supabaseAdmin).not.toHaveBeenCalled();
  });

  it("login 失败（错密码/未知/未验证）→ 唯一形状 401 INVALID_CREDENTIALS", async () => {
    setClient({ signIn: { data: {}, error: { status: 400, message: "Invalid login credentials" } } });
    const res = await login(jsonReq("http://x/api/auth/login", { email: "a@b.com", password: "wrong1" }));
    const b = await readBody(res);
    expect(b.status).toBe(401);
    expect(JSON.parse(b.text).code).toBe("INVALID_CREDENTIALS");
    assertNoEntitlementLeak("login-401", b.text);
  });

  it("login 缺字段 → 400 INVALID_REQUEST", async () => {
    const res = await login(jsonReq("http://x/api/auth/login", { email: "", password: "" }));
    expect((await readBody(res)).status).toBe(400);
    expect(JSON.parse(await res.text()).code).toBe("INVALID_REQUEST");
  });

  it("login 服务 5xx → 503 AUTH_SERVICE_UNAVAILABLE", async () => {
    setClient({ signIn: { data: {}, error: { status: 503, message: "down" } } });
    const res = await login(jsonReq("http://x/api/auth/login", { email: "a@b.com", password: "secret1" }));
    expect(res.status).toBe(503);
    expect(JSON.parse(await res.text()).code).toBe("AUTH_SERVICE_UNAVAILABLE");
  });

  it("recover → 中性 200；reset 成功 → 200；reset 过期 → 401 EXPIRED_RECOVERY", async () => {
    setClient({});
    expect((await recover(jsonReq("http://x/api/auth/recover", { email: "a@b.com" }))).status).toBe(200);

    setClient({ userId: "u1", updateUser: { data: { user: { id: "u1" } }, error: null } });
    expect((await reset(jsonReq("http://x/api/auth/reset", { password: "newpass1" }))).status).toBe(200);

    setClient({ updateUser: { data: {}, error: { status: 401, message: "Auth session missing" } } });
    const ex = await reset(jsonReq("http://x/api/auth/reset", { password: "newpass1" }));
    const b = await readBody(ex);
    expect(b.status).toBe(401);
    expect(JSON.parse(b.text).code).toBe("EXPIRED_RECOVERY");
    assertNoEntitlementLeak("reset-expired", b.text);
  });

  it("callback 验证后 pending 用户 → 重定向 /pending（不进应用）", async () => {
    setClient({ userId: "u1", profile: { status: "pending" } });
    const res = await callback(new NextRequest("http://x/auth/callback?code=abc&from=/dcf"));
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.headers.get("location")).toContain("/pending");
  });

  it("callback 验证后 active 用户 → 进入 from 目标", async () => {
    setClient({ userId: "u1", profile: { status: "active" } });
    const res = await callback(new NextRequest("http://x/auth/callback?code=abc&from=/dcf"));
    expect(res.headers.get("location")).toContain("/dcf");
  });

  it("invite token_hash 验证成功且账号 active → 建立会话并进入安全目标", async () => {
    const calls: Record<string, any[]> = {};
    setClient({ calls, userId: "u1", profile: { status: "active" } });
    const tokenHash = "a".repeat(56);
    const res = await confirmInvite(new NextRequest(`http://x/auth/confirm?token_hash=${tokenHash}&type=invite&next=/account`));
    expect(calls.verifyOtp?.[0]?.[0]).toEqual({ token_hash: tokenHash, type: "invite" });
    expect(res.headers.get("location")).toBe("http://x/account");
  });

  it("invite token_hash 无效或验证失败 → 不建立会话并回登录页", async () => {
    const calls: Record<string, any[]> = {};
    setClient({ calls, verifyOtp: { data: {}, error: { status: 403, message: "expired" } } });
    const invalid = await confirmInvite(new NextRequest("http://x/auth/confirm?token_hash=bad&type=invite&next=/account"));
    expect(invalid.headers.get("location")).toBe("http://x/login?invite=invalid");
    expect(calls.verifyOtp).toBeUndefined();

    const expired = await confirmInvite(new NextRequest(`http://x/auth/confirm?token_hash=${"b".repeat(56)}&type=invite&next=/account`));
    expect(expired.headers.get("location")).toBe("http://x/login?invite=invalid");
  });

  it("invite token_hash 验证后仍非 active → 只能进入 pending，且拒绝开放重定向", async () => {
    setClient({ userId: "u1", profile: { status: "pending" } });
    const res = await confirmInvite(new NextRequest(`http://x/auth/confirm?token_hash=${"c".repeat(56)}&type=invite&next=//evil.example`));
    expect(res.headers.get("location")).toBe("http://x/pending");
  });
});

// ───────────────────────── 枚举安全：existing vs new 字节一致 ─────────────────────────
describe("enumeration safety (existing vs unknown email — byte-identical)", () => {
  it("register：已存在邮箱与新邮箱响应字节一致（状态码+body）", async () => {
    // 新邮箱：signUp 返回一个待确认用户。
    setClient({ signUp: { data: { user: { id: "synthetic-new" }, session: null }, error: null } });
    const rNew = await readBody(await register(jsonReq("http://x/api/auth/register", { email: "new@b.com", password: "secret1" })));

    // 已存在邮箱：Supabase 常返回「已注册」类错误——必须被吞并为同一中性响应。
    setClient({ signUp: { data: {}, error: { status: 422, message: "User already registered", code: "user_already_exists" } } });
    const rExisting = await readBody(await register(jsonReq("http://x/api/auth/register", { email: "exists@b.com", password: "secret1" })));

    expect(rNew.status).toBe(rExisting.status);
    expect(rNew.text).toBe(rExisting.text);
  });

  it("recover：已存在邮箱与新邮箱响应字节一致", async () => {
    setClient({ resetPassword: { data: {}, error: null } });
    const rNew = await readBody(await recover(jsonReq("http://x/api/auth/recover", { email: "new@b.com" })));
    setClient({ resetPassword: { data: {}, error: { status: 400, message: "not found-ish" } } });
    const rExisting = await readBody(await recover(jsonReq("http://x/api/auth/recover", { email: "exists@b.com" })));
    expect(rNew.status).toBe(rExisting.status);
    expect(rNew.text).toBe(rExisting.text);
  });
});

// ───────────────────────── AC-A10 认证/生命周期响应绝不出现 entitlement 文案 ─────────────────────────
describe("AC-A10 auth/lifecycle bodies carry NO entitlement messaging", () => {
  it("所有匿名认证失败 + 找回过期 body 均不含 entitlement 文案", async () => {
    setClient({ signIn: { data: {}, error: { status: 400, message: "Invalid login credentials" } } });
    assertNoEntitlementLeak("login-401", await (await login(jsonReq("http://x/api/auth/login", { email: "a@b.com", password: "x" }))).text());

    setClient({ signUp: { data: {}, error: { status: 422, message: "User already registered" } } });
    assertNoEntitlementLeak("register", await (await register(jsonReq("http://x/api/auth/register", { email: "a@b.com", password: "secret1" }))).text());

    setClient({ updateUser: { data: {}, error: { status: 401, message: "session missing" } } });
    assertNoEntitlementLeak("reset-expired", await (await reset(jsonReq("http://x/api/auth/reset", { password: "newpass1" }))).text());

    // 生命周期拦截文案：断言 proxy 实际使用的唯一真源 lifecycleMessage 的输出（cross-review S1），
    // 而非硬编码副本——未来 proxy 文案回归会被此断言抓到。
    assertNoEntitlementLeak("lifecycle-pending", lifecycleMessage("ACCOUNT_PENDING"));
    assertNoEntitlementLeak("lifecycle-disabled", lifecycleMessage("ACCOUNT_DISABLED"));
    expect(collected.length).toBeGreaterThanOrEqual(5);
  });
});
