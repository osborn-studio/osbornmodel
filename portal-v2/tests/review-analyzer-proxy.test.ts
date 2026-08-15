import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

function mockRequireUser(user: { id: string; tier: string; role: string } | null) {
  vi.doMock("@/lib/auth-server", async (orig) => {
    const actual = await orig() as typeof import("@/lib/auth-server");
    return {
      ...actual,
      requireUser: async () => {
        if (!user) throw new actual.AccessError(401, "未授权，请先登录");
        return user;
      },
    };
  });
}

describe("review analyzer proxy", () => {
  it("rejects an unauthenticated request", async () => {
    mockRequireUser(null);
    const { POST } = await import("@/app/api/review-analyzer/route");
    const response = await POST(new Request("http://x/api/review-analyzer", { method: "POST", body: "{}" }));
    expect(response.status).toBe(401);
  });

  it("forwards an authenticated request with actor context and private caching", async () => {
    vi.stubEnv("RESEARCH_BACKEND_URL", "https://backend.example.com");
    vi.stubEnv("BACKEND_API_KEY", "backend-secret");
    mockRequireUser({ id: "u1", tier: "pro", role: "user" });
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://backend.example.com/review-analyzer");
      expect(init.method).toBe("POST");
      expect(init.headers).toMatchObject({ "x-osborn-actor-id": "u1", "x-osborn-actor-role": "user" });
      return Response.json({ executiveSummary: "ok" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/review-analyzer/route");
    const response = await POST(new Request("http://x/api/review-analyzer", {
      method: "POST",
      body: JSON.stringify({ reviews: [{ text: "a" }, { text: "b" }] }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
