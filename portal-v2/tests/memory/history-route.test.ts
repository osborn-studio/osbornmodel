import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return { ...a, requireUser: vi.fn() };
});
vi.mock("@/lib/memory/store", () => ({ searchMemory: vi.fn(), recentMemory: vi.fn() }));

import { requireUser, AccessError } from "@/lib/auth-server";
import { searchMemory, recentMemory } from "@/lib/memory/store";
import { GET } from "@/app/api/history/route";

describe("GET /api/history", () => {
  beforeEach(() => vi.clearAllMocks());

  it("未登录 → 401", async () => {
    (requireUser as any).mockRejectedValueOnce(new AccessError(401, "x"));
    const res = await GET(new NextRequest("http://x/api/history"));
    expect(res.status).toBe(401);
  });

  it("无 q → recentMemory", async () => {
    (requireUser as any).mockResolvedValueOnce({ id: "u1", tier: "pro", role: "user" });
    (recentMemory as any).mockResolvedValueOnce([{ id: "a", kind: "search", title: "t", created_at: "2026-07-01" }]);
    const res = await GET(new NextRequest("http://x/api/history"));
    expect(res.status).toBe(200);
    expect(recentMemory).toHaveBeenCalledWith("u1", 50);
    const json = await res.json();
    expect(json.items).toHaveLength(1);
  });

  it("有 q → searchMemory", async () => {
    (requireUser as any).mockResolvedValueOnce({ id: "u1", tier: "pro", role: "user" });
    (searchMemory as any).mockResolvedValueOnce([{ id: "b", kind: "model_run", title: "t2", created_at: "2026-07-02" }]);
    const res = await GET(new NextRequest("http://x/api/history?q=%E8%8C%85%E5%8F%B0"));
    expect(res.status).toBe(200);
    expect(searchMemory).toHaveBeenCalledWith("u1", "茅台");
  });
});
