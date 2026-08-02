import { describe, expect, it, vi, beforeEach } from "vitest";

// 用真实的 accessErrorResponse，但把 assertEntitled/requireUser 换成假实现，
// 这样才能在不碰 Supabase 的情况下驱动 401/403/200 三条路径。
vi.mock("@/lib/auth-server", async (orig) => {
  const actual = await orig<any>();
  return { ...actual, assertEntitled: vi.fn(), requireUser: vi.fn(), accessErrorResponse: actual.accessErrorResponse };
});
vi.mock("@/lib/backend-proxy", () => ({
  backendActorHeaders: (user: { id: string; role: string | null }) => ({
    "x-osborn-actor-id": user.id,
    "x-osborn-actor-role": user.role ?? "user",
  }),
  proxyBackend: vi.fn(async () => Response.json({ ok: true })),
}));
vi.mock("@/lib/memory/store", () => ({ saveMemory: vi.fn(async () => undefined) }));

import { assertEntitled, AccessError } from "@/lib/auth-server";
import { POST } from "@/app/api/dcf/route";

describe("POST /api/dcf 守卫", () => {
  beforeEach(() => vi.clearAllMocks());

  it("未授权 → 401", async () => {
    (assertEntitled as any).mockRejectedValueOnce(new AccessError(401, "x"));
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: "{}" }));
    expect(res.status).toBe(401);
  });

  it("无权限 → 403", async () => {
    (assertEntitled as any).mockRejectedValueOnce(new AccessError(403, "x"));
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: "{}" }));
    expect(res.status).toBe(403);
  });

  it("授权+有权限 → 透传后端 200", async () => {
    (assertEntitled as any).mockResolvedValueOnce({ id: "u1", tier: "pro", role: "user" });
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: "{}" }));
    expect(res.status).toBe(200);
  });
});
