import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return { ...a, requireUser: vi.fn() };
});
vi.mock("@/lib/access/consume", () => ({ consumeSearch: vi.fn() }));
vi.mock("@/lib/backend-proxy", () => ({ proxyBackend: vi.fn(async () => Response.json({ results: [] })) }));
vi.mock("@/lib/memory/store", () => ({ saveMemory: vi.fn(async () => undefined) }));

import { requireUser, AccessError } from "@/lib/auth-server";
import { consumeSearch } from "@/lib/access/consume";
import { saveMemory } from "@/lib/memory/store";
import { POST } from "@/app/api/search/route";

describe("POST /api/search", () => {
  beforeEach(() => vi.clearAllMocks());

  it("未登录 → 401", async () => {
    (requireUser as any).mockRejectedValueOnce(new AccessError(401, "x"));
    const res = await POST(new Request("http://x/api/search", { method: "POST", body: JSON.stringify({ query: "a" }) }));
    expect(res.status).toBe(401);
  });

  it("超配额 → 429", async () => {
    (requireUser as any).mockResolvedValueOnce({ id: "u", tier: "free", role: "user" });
    (consumeSearch as any).mockResolvedValueOnce({ ok: false });
    const res = await POST(new Request("http://x/api/search", { method: "POST", body: JSON.stringify({ query: "a" }) }));
    expect(res.status).toBe(429);
  });

  it("正常 → 透传后端 200，并写入记忆", async () => {
    (requireUser as any).mockResolvedValueOnce({ id: "u", tier: "pro", role: "user" });
    (consumeSearch as any).mockResolvedValueOnce({ ok: true });
    const res = await POST(new Request("http://x/api/search", { method: "POST", body: JSON.stringify({ query: "a" }) }));
    expect(res.status).toBe(200);
    expect(saveMemory).toHaveBeenCalledWith("u", expect.objectContaining({ kind: "search" }));
  });

  it("saveMemory 抛错 → 仍返回代理后的 200（非致命）", async () => {
    (requireUser as any).mockResolvedValueOnce({ id: "u", tier: "pro", role: "user" });
    (consumeSearch as any).mockResolvedValueOnce({ ok: true });
    (saveMemory as any).mockRejectedValueOnce(new Error("db down"));
    const res = await POST(new Request("http://x/api/search", { method: "POST", body: JSON.stringify({ query: "a" }) }));
    expect(res.status).toBe(200);
  });
});
