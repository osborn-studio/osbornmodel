import { afterEach, describe, expect, it, vi } from "vitest";
import { proxyBackend } from "@/lib/backend-proxy";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function env() {
  vi.stubEnv("RESEARCH_BACKEND_URL", "https://backend.example.com");
  vi.stubEnv("BACKEND_API_KEY", "sk");
}

describe("proxyBackend", () => {
  it("未配置 env → 503", async () => {
    vi.stubEnv("RESEARCH_BACKEND_URL", "");
    vi.stubEnv("BACKEND_API_KEY", "");
    expect((await proxyBackend("/jobs")).status).toBe(503);
  });
  it("注入 Bearer 并透传状态与 Content-Type", async () => {
    env();
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://backend.example.com/jobs");
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk");
      return new Response("<html>r</html>", { status: 200, headers: { "Content-Type": "text/html" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await proxyBackend("/jobs");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.text()).toBe("<html>r</html>");
  });
  it("POST 透传 body", async () => {
    env();
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.method).toBe("POST");
      expect(init.body).toBe('{"companyName":"A"}');
      return Response.json({ jobId: "1" }, { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await proxyBackend("/jobs", { method: "POST", body: '{"companyName":"A"}' });
    expect(res.status).toBe(201);
  });
  it("后端不可达 → 502", async () => {
    env();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("conn refused"); }));
    expect((await proxyBackend("/jobs")).status).toBe(502);
  });
});
