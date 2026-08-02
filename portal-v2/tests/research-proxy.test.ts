import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

function stubEnv() {
  vi.stubEnv("RESEARCH_BACKEND_URL", "https://backend.example.com");
  vi.stubEnv("BACKEND_API_KEY", "sk");
}

// research/jobs 路由已迁移到 requireUser()。这里 mock requireUser 而非 isAuthenticated：
// 拒绝时用真实的 AccessError + accessErrorResponse 走 401 分支，授权时 resolve 一个假用户。
function mockRequireUser(user: { id: string; tier: string; role: string } | null) {
  vi.doMock("@/lib/auth-server", async (orig) => {
    const actual = await orig<any>();
    return {
      ...actual,
      requireUser: async () => {
        if (!user) throw new actual.AccessError(401, "未授权，请先登录");
        return user;
      },
    };
  });
}

describe("research jobs proxy", () => {
  it("未登录 GET → 401", async () => {
    mockRequireUser(null);
    const { GET } = await import("@/app/api/research/jobs/route");
    expect((await GET(new Request("http://x/api/research/jobs"))).status).toBe(401);
  });
  it("已登录 GET 透传 taskType 查询", async () => {
    stubEnv();
    mockRequireUser({ id: "u1", tier: "pro", role: "user" });
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://backend.example.com/jobs?taskType=ma-scan");
      expect(init.headers).toMatchObject({ "x-osborn-actor-id": "u1", "x-osborn-actor-role": "user" });
      return Response.json({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/research/jobs/route");
    const res = await GET(new Request("http://x/api/research/jobs?taskType=ma-scan"));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
  });
  it("已登录 POST 透传 body", async () => {
    stubEnv();
    mockRequireUser({ id: "u1", tier: "pro", role: "user" });
    const fetchMock = vi.fn(async (_u: string, init: RequestInit) => {
      expect(init.method).toBe("POST");
      expect(init.headers).toMatchObject({ "x-osborn-actor-id": "u1", "x-osborn-actor-role": "user" });
      expect(String(init.body)).toContain("ma-scan");
      return Response.json({ jobId: "1" }, { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { POST } = await import("@/app/api/research/jobs/route");
    const res = await POST(new Request("http://x/api/research/jobs", { method: "POST", body: JSON.stringify({ taskType: "ma-scan", input: { keyword: "锂电" } }) }));
    expect(res.status).toBe(201);
  });
  it("已登录 DELETE 映射到后端显式 cancel 控制", async () => {
    stubEnv();
    mockRequireUser({ id: "u1", tier: "pro", role: "user" });
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://backend.example.com/jobs/job-1/cancel");
      expect(init.method).toBe("POST");
      return Response.json({ job: { id: "job-1", status: "cancelled" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { DELETE } = await import("@/app/api/research/jobs/[jobId]/route");
    const res = await DELETE(new Request("http://x/api/research/jobs/job-1", { method: "DELETE" }), {
      params: Promise.resolve({ jobId: "job-1" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
  it("未登录 POST → 401", async () => {
    mockRequireUser(null);
    const { POST } = await import("@/app/api/research/jobs/route");
    expect((await POST(new Request("http://x/api/research/jobs", { method: "POST", body: "{}" }))).status).toBe(401);
  });
});
