import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return { ...a, assertEntitled: vi.fn() };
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
import { proxyBackend } from "@/lib/backend-proxy";
import { saveMemory } from "@/lib/memory/store";
import { POST } from "@/app/api/dcf/route";

describe("POST /api/dcf", () => {
  beforeEach(() => vi.clearAllMocks());

  it("无权限 → 403", async () => {
    (assertEntitled as any).mockRejectedValueOnce(new AccessError(403, "x"));
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: JSON.stringify({ company: "A" }) }));
    expect(res.status).toBe(403);
  });

  it("正常 → 透传后端 200，并写入记忆", async () => {
    (assertEntitled as any).mockResolvedValueOnce({ id: "u1", tier: "pro", role: "user" });
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: JSON.stringify({ company: "贵州茅台" }) }));
    expect(res.status).toBe(200);
    expect(proxyBackend).toHaveBeenCalledWith("/dcf", expect.objectContaining({
      method: "POST",
      headers: { "x-osborn-actor-id": "u1", "x-osborn-actor-role": "user" },
    }));
    expect(saveMemory).toHaveBeenCalledWith("u1", expect.objectContaining({ kind: "model_run" }));
  });

  it("saveMemory 抛错 → 仍返回代理后的 200（非致命）", async () => {
    (assertEntitled as any).mockResolvedValueOnce({ id: "u1", tier: "pro", role: "user" });
    (saveMemory as any).mockRejectedValueOnce(new Error("db down"));
    const res = await POST(new Request("http://x/api/dcf", { method: "POST", body: JSON.stringify({ company: "贵州茅台" }) }));
    expect(res.status).toBe(200);
  });
});
