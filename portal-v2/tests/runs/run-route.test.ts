import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-server", async (original) => {
  const actual = await original<typeof import("@/lib/auth-server")>();
  return { ...actual, assertModelAccess: vi.fn() };
});
vi.mock("@/lib/runs/server", () => ({
  consumeRunRateLimit: vi.fn(async () => true),
  serverRunStore: vi.fn(() => ({ synthetic: true })),
}));
vi.mock("@/lib/runs/service", async (original) => {
  const actual = await original<typeof import("@/lib/runs/service")>();
  return { ...actual, executeDurableRun: vi.fn() };
});

import { AccessError, assertModelAccess } from "@/lib/auth-server";
import { executeDurableRun, RunServiceError } from "@/lib/runs/service";
import { consumeRunRateLimit } from "@/lib/runs/server";
import { POST } from "@/app/api/models/[modelId]/runs/route";

function request(body: unknown) {
  return new Request("http://x/api/models/income-hold/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/models/[modelId]/runs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RUN_PERSISTENCE_ENABLED = "true";
    (assertModelAccess as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "u1", status: "active", role: "owner", tier: "free" });
    (consumeRunRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  });
  afterEach(() => { delete process.env.RUN_PERSISTENCE_ENABLED; });

  it("is fail-closed behind the production feature flag", async () => {
    process.env.RUN_PERSISTENCE_ENABLED = "false";
    const res = await POST(request({ idempotencyKey: "acceptance-run-0001", inputs: {} }) as never, {
      params: Promise.resolve({ modelId: "income-hold" }),
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "RUN_PERSISTENCE_DISABLED", retriable: false });
    expect(executeDurableRun).not.toHaveBeenCalled();
  });

  it("enforces model entitlement before accepting payloads", async () => {
    (assertModelAccess as ReturnType<typeof vi.fn>).mockRejectedValue(new AccessError(403, "denied"));
    const res = await POST(request({ idempotencyKey: "acceptance-run-0001", inputs: {} }) as never, {
      params: Promise.resolve({ modelId: "income-hold" }),
    });
    expect(res.status).toBe(403);
    expect(executeDurableRun).not.toHaveBeenCalled();
  });

  it("requires a client idempotency key", async () => {
    const res = await POST(request({ inputs: {} }) as never, { params: Promise.resolve({ modelId: "income-hold" }) });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "IDEMPOTENCY_KEY_REQUIRED" });
  });

  it("rejects requests above the atomic per-user bound", async () => {
    (consumeRunRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    const res = await POST(request({ idempotencyKey: "acceptance-run-0001", inputs: {} }) as never, {
      params: Promise.resolve({ modelId: "income-hold" }),
    });
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: "RATE_LIMITED", retriable: true });
    expect(executeDurableRun).not.toHaveBeenCalled();
  });

  it("fails closed with a stable private response when the limiter is unavailable", async () => {
    (consumeRunRateLimit as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("database secret"));
    const res = await POST(request({ idempotencyKey: "acceptance-run-0001", inputs: {} }) as never, {
      params: Promise.resolve({ modelId: "income-hold" }),
    });
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = await res.json();
    expect(body).toMatchObject({ code: "RUN_RATE_LIMIT_UNAVAILABLE", retriable: true });
    expect(JSON.stringify(body)).not.toMatch(/database secret/i);
    expect(executeDurableRun).not.toHaveBeenCalled();
  });

  it("returns committed run metadata with private/no-store headers", async () => {
    (executeDurableRun as ReturnType<typeof vi.fn>).mockResolvedValue({
      runId: "run-1", modelId: "income-hold", modelVersion: "0.9.0",
      createdAt: "2026-08-02T00:00:00.000Z", result: { outputs: {} },
      provenanceStatus: "not_applicable", deduplicated: false,
    });
    const res = await POST(request({ idempotencyKey: "acceptance-run-0001", inputs: {} }) as never, {
      params: Promise.resolve({ modelId: "income-hold" }),
    });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-correlation-id")).toMatch(/.+/);
    expect(await res.json()).toMatchObject({ runId: "run-1", modelVersion: "0.9.0", result: { outputs: {} } });
  });

  it("maps stable run errors without returning raw database details", async () => {
    (executeDurableRun as ReturnType<typeof vi.fn>).mockRejectedValue(
      new RunServiceError("RUN_COMMIT_FAILED", 503, "运行记录提交失败", "commit", true),
    );
    const res = await POST(request({ idempotencyKey: "acceptance-run-0001", inputs: {} }) as never, {
      params: Promise.resolve({ modelId: "income-hold" }),
    });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toMatchObject({ code: "RUN_COMMIT_FAILED", retriable: true, correlationId: expect.any(String) });
    expect(JSON.stringify(body)).not.toMatch(/postgres|constraint|stack/i);
  });
});
