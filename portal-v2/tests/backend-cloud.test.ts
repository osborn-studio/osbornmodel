import { afterEach, describe, expect, it, vi } from "vitest";
import { CLOUD_RESEARCH_ORIGIN, researchBackendOrigin } from "@/lib/backend-origin";
import { proxyBackend } from "@/lib/backend-proxy";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("desktop-independent cloud origin", () => {
  it("defaults production to the fixed cloud origin", () => {
    expect(researchBackendOrigin({ NODE_ENV: "production" })).toBe(CLOUD_RESEARCH_ORIGIN);
    expect(researchBackendOrigin({ VERCEL_ENV: "preview" })).toBe(CLOUD_RESEARCH_ORIGIN);
  });
  it.each([
    "http://localhost:8990", "http://127.0.0.1:8990", "http://192.168.1.2:8990",
    "https://stale.trycloudflare.com", "https://research-api.osbornmodel.com.attacker.test",
    "https://research-api.osbornmodel.com/path", "https://research-api.osbornmodel.com?target=local",
    "https://user:password@research-api.osbornmodel.com", "ftp://research-api.osbornmodel.com",
  ])("rejects invalid deployed configuration before sending credentials: %s", async (url) => {
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("RESEARCH_BACKEND_URL", url); vi.stubEnv("BACKEND_API_KEY", "private-test-key");
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const response = await proxyBackend("/jobs");
    expect(response.status).toBe(503); expect(fetchMock).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).not.toContain(url);
  });
  it("permits an explicit developer backend only outside a deployed environment", () => {
    expect(researchBackendOrigin({ NODE_ENV: "development", RESEARCH_BACKEND_URL: "http://localhost:8990/" })).toBe("http://localhost:8990");
  });
  it("uses private requests, refuses redirects and applies a bounded timeout", async () => {
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("RESEARCH_BACKEND_URL", CLOUD_RESEARCH_ORIGIN); vi.stubEnv("BACKEND_API_KEY", "test-key");
    const fetchMock = vi.fn(async (_url, init) => {
      expect(init.redirect).toBe("error"); expect(init.cache).toBe("no-store"); expect(init.signal).toBeInstanceOf(AbortSignal);
      return Response.json({ jobs: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    expect((await proxyBackend("/jobs")).status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe(CLOUD_RESEARCH_ORIGIN + "/jobs");
  });
  it("returns a safe timeout without exposing internal errors", async () => {
    vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("RESEARCH_BACKEND_URL", CLOUD_RESEARCH_ORIGIN); vi.stubEnv("BACKEND_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("secret internal detail", "TimeoutError"); }));
    const response = await proxyBackend("/dcf", { timeoutMs: 240_000 });
    expect(response.status).toBe(504); expect(await response.text()).not.toContain("secret internal detail");
  });
});
