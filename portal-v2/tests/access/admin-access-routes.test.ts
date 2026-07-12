import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

// 用真实 accessErrorResponse / AccessError / PolicyError，但把 assertSkill 与 policy-service 变更包装
// 换成假实现，从而在不碰 Supabase service-role 的前提下驱动 401/403/200 与 denylist 映射。
vi.mock("@/lib/auth-server", async (orig) => {
  const actual = await orig<any>();
  return { ...actual, assertSkill: vi.fn() };
});
vi.mock("@/lib/access/policy-service", async (orig) => {
  const actual = await orig<any>();
  return {
    ...actual,
    listUsers: vi.fn(async () => [{ id: "owner-B", role: "owner", status: "pending", tier: "free" }]),
    approveRegistration: vi.fn(async () => "evt-approve"),
    rejectRegistration: vi.fn(async () => "evt-reject"),
    grant: vi.fn(async () => "evt-grant"),
    revoke: vi.fn(async () => "evt-revoke"),
    inspectOwnerData: vi.fn(async (userId: string, purpose: string, actor: any) => {
      if (actor?.role !== "admin") throw new actual.PolicyError("DENY_OWNER_TO_OWNER", "denied", 403);
      if (!purpose) throw new actual.PolicyError("PURPOSE_REQUIRED", "purpose required", 400);
      return { auditEventId: "evt-inspect", correlationId: "c", recordClasses: ["registration"], data: { registration: { id: userId }, permissions: [], usage: [], runs: [] } };
    }),
  };
});

import { assertSkill, AccessError } from "@/lib/auth-server";
import { grant, PolicyError } from "@/lib/access/policy-service";
import { GET as usersGET } from "@/app/api/admin/access/users/route";
import { POST as approvePOST } from "@/app/api/admin/access/approve/route";
import { POST as rejectPOST } from "@/app/api/admin/access/reject/route";
import { POST as grantPOST } from "@/app/api/admin/access/grant/route";
import { POST as revokePOST } from "@/app/api/admin/access/revoke/route";
import { GET as ownerDataGET } from "@/app/api/admin/access/owner-data/route";

const skill = assertSkill as unknown as ReturnType<typeof vi.fn>;
const grantMock = grant as unknown as ReturnType<typeof vi.fn>;

function post(url: string, body: unknown) {
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
function get(url: string) {
  return new Request(url, { method: "GET" });
}

const asAdmin = () => skill.mockResolvedValue({ id: "admin-root", tier: "pro", role: "admin", status: "active" });
const asManagerOwner = () => skill.mockResolvedValue({ id: "owner-A", tier: "pro", role: "owner", status: "active" });

// 功能开关（item 7）：默认不由本文件全局开启；行为测试各自在 describe 内显式置 "1"，
// gate 测试则显式留空以证明 fail-closed。每个用例后清理，避免跨文件泄漏。
const enableAdmin = () => { process.env.ACCESS_ADMIN_ENABLED = "1"; };
beforeEach(() => vi.clearAllMocks());
afterEach(() => { delete process.env.ACCESS_ADMIN_ENABLED; });

// ───────────────────────── ITEM 7 fail-closed feature gate (default OFF) ─────────────────────────
describe("ITEM 7 ACCESS_ADMIN_ENABLED default-off ⇒ 503 even for an admin", () => {
  beforeEach(() => { delete process.env.ACCESS_ADMIN_ENABLED; }); // flag unset
  const cases: [string, () => Promise<Response>][] = [
    ["users GET", () => usersGET(get("http://x/api/admin/access/users"))],
    ["approve POST", () => approvePOST(post("http://x/api/admin/access/approve", { userId: "owner-B" }))],
    ["reject POST", () => rejectPOST(post("http://x/api/admin/access/reject", { userId: "owner-B" }))],
    ["grant POST", () => grantPOST(post("http://x/api/admin/access/grant", { userId: "owner-B", resourceKind: "model", resourceId: "msm" }))],
    ["revoke POST", () => revokePOST(post("http://x/api/admin/access/revoke", { userId: "owner-B", resourceKind: "model", resourceId: "msm" }))],
    ["owner-data GET", () => ownerDataGET(get("http://x/api/admin/access/owner-data?userId=owner-B&purpose=x"))],
  ];
  for (const [label, run] of cases) {
    it(`${label} → 503 ACCESS_ADMIN_DISABLED`, async () => {
      asAdmin(); // 即使是 admin，flag 关闭仍 503（先于 assertSkill/policy-service）
      const res = await run();
      expect(res.status).toBe(503);
      expect((await res.json()).code).toBe("ACCESS_ADMIN_DISABLED");
    });
  }

  it("flag set ⇒ 恢复正常（grant 走到 policy-service）", async () => {
    enableAdmin();
    asAdmin();
    const res = await grantPOST(post("http://x/api/admin/access/grant", { userId: "owner-B", resourceKind: "model", resourceId: "msm" }));
    expect(res.status).toBe(200);
    expect((await res.json()).auditEventId).toBe("evt-grant");
  });
});

// ───────────────────────── AC-A04 owner without access.manage → 403 on every endpoint ─────────────────────────
describe("AC-A04 owner (no access.manage) gets 403 on every admin endpoint", () => {
  beforeEach(enableAdmin); // gate 开启，才能验证到 assertSkill 的 403
  const cases: [string, () => Promise<Response>][] = [
    ["users GET", () => usersGET(get("http://x/api/admin/access/users"))],
    ["approve POST", () => approvePOST(post("http://x/api/admin/access/approve", { userId: "owner-B" }))],
    ["reject POST", () => rejectPOST(post("http://x/api/admin/access/reject", { userId: "owner-B" }))],
    ["grant POST", () => grantPOST(post("http://x/api/admin/access/grant", { userId: "owner-B", resourceKind: "model", resourceId: "msm" }))],
    ["revoke POST", () => revokePOST(post("http://x/api/admin/access/revoke", { userId: "owner-B", resourceKind: "model", resourceId: "msm" }))],
    ["owner-data GET", () => ownerDataGET(get("http://x/api/admin/access/owner-data?userId=owner-B&purpose=x"))],
  ];
  for (const [label, run] of cases) {
    it(`${label} → 403`, async () => {
      skill.mockRejectedValueOnce(new AccessError(403, "该资源需要更高权限（skill:access.manage）"));
      const res = await run();
      expect(res.status).toBe(403);
    });
  }

  it("未登录 → 401（以 users 为代表）", async () => {
    skill.mockRejectedValueOnce(new AccessError(401, "未授权，请先登录"));
    const res = await usersGET(get("http://x/api/admin/access/users"));
    expect(res.status).toBe(401);
  });
});

// ───────────────────────── admin-only happy paths (typed bodies) ─────────────────────────
describe("admin endpoints (access.manage) happy paths", () => {
  beforeEach(enableAdmin);
  it("users GET → 200 列表", async () => {
    asAdmin();
    const res = await usersGET(get("http://x/api/admin/access/users"));
    expect(res.status).toBe(200);
    expect((await res.json()).users.length).toBe(1);
  });

  it("approve/reject/grant/revoke → 200 + auditEventId", async () => {
    asAdmin();
    for (const [run, key] of [
      [() => approvePOST(post("http://x", { userId: "owner-B" })), "evt-approve"],
      [() => rejectPOST(post("http://x", { userId: "owner-B" })), "evt-reject"],
      [() => grantPOST(post("http://x", { userId: "owner-B", resourceKind: "model", resourceId: "msm" })), "evt-grant"],
      [() => revokePOST(post("http://x", { userId: "owner-B", resourceKind: "model", resourceId: "msm" })), "evt-revoke"],
    ] as [() => Promise<Response>, string][]) {
      const res = await run();
      expect(res.status).toBe(200);
      expect((await res.json()).auditEventId).toBe(key);
    }
  });

  it("grant 缺字段 → 400 INVALID_REQUEST", async () => {
    asAdmin();
    const res = await grantPOST(post("http://x", { userId: "owner-B" }));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("INVALID_REQUEST");
  });

  it("owner-data（admin + purpose）→ 200 数据", async () => {
    asAdmin();
    const res = await ownerDataGET(get("http://x/api/admin/access/owner-data?userId=owner-B&purpose=support"));
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.auditEventId).toBe("evt-inspect");
    expect(b.data.registration.id).toBe("owner-B");
  });

  it("owner-data 缺 purpose → 400 PURPOSE_REQUIRED（PolicyError 映射）", async () => {
    asAdmin();
    const res = await ownerDataGET(get("http://x/api/admin/access/owner-data?userId=owner-B"));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("PURPOSE_REQUIRED");
  });

  it("owner-data：持 access.manage 的 owner 也被拒（owner-to-owner）→ 403", async () => {
    // 该 owner 通过了 assertSkill('access.manage')，但 policy-service 以 actor.role!=='admin' 拒绝查阅。
    asManagerOwner();
    const res = await ownerDataGET(get("http://x/api/admin/access/owner-data?userId=owner-B&purpose=support"));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("DENY_OWNER_TO_OWNER");
  });
});

// ───────────────────────── N2 leak-prevention: HTTP responses never carry raw errors ─────────────────────────
const SECRET = "eyJsecretABC123";
describe("N2 no raw DB error / secret leaks into HTTP responses", () => {
  beforeEach(enableAdmin);

  it("(a) MUTATION_FAILED with a secret-bearing raw cause ⇒ body has only generic {code,message,correlation_id}", async () => {
    asAdmin();
    grantMock.mockRejectedValueOnce(
      new PolicyError("MUTATION_FAILED", "变更失败", 400, `duplicate key value violates unique constraint "x"; token=${SECRET}`),
    );
    const res = await grantPOST(post("http://x", { userId: "owner-B", resourceKind: "model", resourceId: "msm" }));
    const text = await res.text();
    expect(res.status).toBe(400);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("duplicate key");
    expect(text).not.toContain("unique constraint");
    const body = JSON.parse(text);
    expect(body).toMatchObject({ code: "MUTATION_FAILED", message: "变更失败，请重试" });
    expect(typeof body.correlation_id).toBe("string");
    expect(body.correlation_id.length).toBeGreaterThan(0);
    // 绝无原始 message / diagnostic 字段泄漏
    expect(body).not.toHaveProperty("diagnostic");
    expect(body).not.toHaveProperty("error");
  });

  it("(b) ORPHANED_UNAUDITED_MUTATION with .causes secret ⇒ body carries no .causes/secret, only generic shape", async () => {
    asAdmin();
    const orphan = Object.assign(
      new PolicyError("ORPHANED_UNAUDITED_MUTATION", "未审计变更无法回滚", 500),
      { causes: { audit: `token=${SECRET}`, compensate: "delete down" } },
    );
    grantMock.mockRejectedValueOnce(orphan);
    const res = await grantPOST(post("http://x", { userId: "owner-B", resourceKind: "model", resourceId: "msm" }));
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("causes");
    const body = JSON.parse(text);
    expect(body).toMatchObject({ code: "ORPHANED_UNAUDITED_MUTATION", message: "内部错误" });
    expect(typeof body.correlation_id).toBe("string");
    expect(body).not.toHaveProperty("causes");
  });
});
