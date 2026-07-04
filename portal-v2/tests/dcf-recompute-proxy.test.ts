import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

function stubEnv() {
  vi.stubEnv("RESEARCH_BACKEND_URL", "https://backend.example.com");
  vi.stubEnv("BACKEND_API_KEY", "sk");
}

// dcf/recompute 路由已迁移到 assertEntitled("model","dcf")。
// mock assertEntitled 而非 isAuthenticated：拒绝时抛真实 AccessError(401) 走 401 分支，
// 授权时 resolve 一个假用户，让请求继续透传到后端。
function mockAssertEntitled(user: { id: string; tier: string; role: string } | null) {
  vi.doMock("@/lib/auth-server", async (orig) => {
    const actual = await orig<any>();
    return {
      ...actual,
      assertEntitled: async () => {
        if (!user) throw new actual.AccessError(401, "未授权，请先登录");
        return user;
      },
    };
  });
}

describe("dcf recompute proxy", () => {
  it("未登录 POST → 401", async () => {
    mockAssertEntitled(null);
    const { POST } = await import("@/app/api/dcf/recompute/route");
    const res = await POST(new Request("http://x/api/dcf/recompute", { method: "POST", body: "{}" }));
    expect(res.status).toBe(401);
  });

  it("已登录 POST 透传 company + assumptions 到后端 /dcf/recompute", async () => {
    stubEnv();
    mockAssertEntitled({ id: "u1", tier: "pro", role: "user" });
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://backend.example.com/dcf/recompute");
      expect(init.method).toBe("POST");
      const body = String(init.body);
      expect(body).toContain("宁德时代");
      expect(body).toContain("assumptions");
      expect(body).toContain("wacc");
      return Response.json({ company: "宁德时代", valuation: {} }, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/dcf/recompute/route");
    const res = await POST(new Request("http://x/api/dcf/recompute", {
      method: "POST",
      body: JSON.stringify({ company: "宁德时代", assumptions: { wacc: 0.1, terminalG: 0.025, revenueLines: [] } }),
    }));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
  });
});
