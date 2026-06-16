import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

function stubEnv() {
  vi.stubEnv("RESEARCH_BACKEND_URL", "https://backend.example.com");
  vi.stubEnv("BACKEND_API_KEY", "sk");
}

describe("research jobs proxy", () => {
  it("未登录 GET → 401", async () => {
    vi.doMock("@/lib/auth-server", () => ({ isAuthenticated: async () => false }));
    const { GET } = await import("@/app/api/research/jobs/route");
    expect((await GET(new Request("http://x/api/research/jobs"))).status).toBe(401);
  });
  it("已登录 GET 透传 taskType 查询", async () => {
    stubEnv();
    vi.doMock("@/lib/auth-server", () => ({ isAuthenticated: async () => true }));
    const fetchMock = vi.fn(async (url: string) => { expect(url).toBe("https://backend.example.com/jobs?taskType=ma-scan"); return Response.json({ jobs: [] }); });
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/research/jobs/route");
    const res = await GET(new Request("http://x/api/research/jobs?taskType=ma-scan"));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
  });
  it("已登录 POST 透传 body", async () => {
    stubEnv();
    vi.doMock("@/lib/auth-server", () => ({ isAuthenticated: async () => true }));
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => { expect(init.method).toBe("POST"); expect(String(init.body)).toContain("ma-scan"); return Response.json({ jobId: "1" }, { status: 201 }); });
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/research/jobs/route");
    const res = await POST(new Request("http://x/api/research/jobs", { method: "POST", body: JSON.stringify({ taskType: "ma-scan", input: { keyword: "锂电" } }) }));
    expect(res.status).toBe(201);
  });
  it("未登录 POST → 401", async () => {
    vi.doMock("@/lib/auth-server", () => ({ isAuthenticated: async () => false }));
    const { POST } = await import("@/app/api/research/jobs/route");
    expect((await POST(new Request("http://x/api/research/jobs", { method: "POST", body: "{}" }))).status).toBe(401);
  });
});
