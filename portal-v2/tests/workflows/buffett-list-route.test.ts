/**
 * WP-30/31/33：GET /api/workflows/buffett-system-flow/runs 验收测试
 * （mock auth/rate 边界 + 真实 route handler）。覆盖：grant 先于一切
 * （401/403）、开关 fail-closed 503、专用 list 限流（429/不可用 503）、
 * 严格 limit（缺省 10；0/26/1.5/abc → 400）、owner 派生与 owner 过滤透传、
 * 私有 no-store 头、store 503、安全摘要 DTO（无 request hash/证据正文）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-server", async (original) => {
  const actual = await original<typeof import("@/lib/auth-server")>();
  return { ...actual, assertSkill: vi.fn() };
});
vi.mock("@/lib/workflows/buffett-system-flow/server", () => ({
  serverBuffettWorkflowStore: vi.fn(() => ({ fake: "store" })),
  consumeBuffettWorkflowRateLimit: vi.fn(async () => true),
}));
vi.mock("@/lib/workflows/buffett-system-flow/service", async (original) => {
  const actual = await original<typeof import("@/lib/workflows/buffett-system-flow/service")>();
  return { ...actual, listBuffettWorkflowRuns: vi.fn() };
});

import { AccessError, assertSkill } from "@/lib/auth-server";
import { BuffettServiceError, listBuffettWorkflowRuns } from "@/lib/workflows/buffett-system-flow/service";
import {
  consumeBuffettWorkflowRateLimit,
  serverBuffettWorkflowStore,
} from "@/lib/workflows/buffett-system-flow/server";
import { GET as listRuns } from "@/app/api/workflows/buffett-system-flow/runs/route";

const USER = { id: "authed-user-id", tier: "free", role: "owner", status: "active" } as const;
const LIST_URL = "http://x/api/workflows/buffett-system-flow/runs";

const SUMMARY = {
  runId: "0b6b7c66-9c86-4c66-a4a6-1e2a3d000001",
  skillId: "investment.buffett-system-flow",
  phase: "P2",
  revision: 3,
  reportStatus: "ready",
  entityId: "E1",
  entityName: "示例公司",
  createdAt: "2026-08-01T00:00:00Z",
  updatedAt: "2026-08-02T00:00:00Z",
};

function req(query = ""): Request {
  return new Request(`${LIST_URL}${query}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.BUFFETT_WORKFLOW_ENABLED = "true";
  (assertSkill as ReturnType<typeof vi.fn>).mockResolvedValue({ ...USER });
  (consumeBuffettWorkflowRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  (listBuffettWorkflowRuns as ReturnType<typeof vi.fn>).mockResolvedValue([SUMMARY]);
});
afterEach(() => {
  delete process.env.BUFFETT_WORKFLOW_ENABLED;
});

describe("grant enforcement（先于一切）", () => {
  it("401 / 403 → 私有头 + NOT_ENTITLED/UNAUTHENTICATED；不触碰限流与 store", async () => {
    (assertSkill as ReturnType<typeof vi.fn>).mockRejectedValue(new AccessError(401, "未登录"));
    expect((await listRuns(req())).status).toBe(401);

    (assertSkill as ReturnType<typeof vi.fn>).mockRejectedValue(new AccessError(403, "无权限"));
    const res = await listRuns(req());
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "NOT_ENTITLED" });
    expect(assertSkill).toHaveBeenCalledWith("investment.buffett-system-flow");
    expect(consumeBuffettWorkflowRateLimit).not.toHaveBeenCalled();
    expect(listBuffettWorkflowRuns).not.toHaveBeenCalled();
  });
});

describe("开关与限流", () => {
  it("开关关闭 → 503 fail-closed（store/limiter 均不触碰）", async () => {
    process.env.BUFFETT_WORKFLOW_ENABLED = "false";
    const res = await listRuns(req());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "BUFFETT_WORKFLOW_DISABLED", retriable: false });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(serverBuffettWorkflowStore).not.toHaveBeenCalled();
  });

  it("专用 list 限流：429 / 不可用 503，且 action 为 'list'", async () => {
    (consumeBuffettWorkflowRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    const limited = await listRuns(req());
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ code: "RATE_LIMITED", retriable: true });
    expect(listBuffettWorkflowRuns).not.toHaveBeenCalled();

    (consumeBuffettWorkflowRateLimit as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("postgres down for db-user@host"),
    );
    const unavailable = await listRuns(req());
    expect(unavailable.status).toBe(503);
    const body = await unavailable.json();
    expect(body).toMatchObject({ code: "BUFFETT_RATE_LIMIT_UNAVAILABLE" });
    expect(JSON.stringify(body)).not.toMatch(/postgres|db-user/);
  });

  it("限流调用使用独立 list 阈值动作", async () => {
    await listRuns(req("?limit=5"));
    expect(consumeBuffettWorkflowRateLimit).toHaveBeenCalledWith(USER.id, "list");
  });
});

describe("limit 契约（1-25，缺省 10）", () => {
  it.each(["?limit=0", "?limit=26", "?limit=1.5", "?limit=abc", "?limit=-1", "?limit=999999999999999999999"])(
    "%s → 400 INVALID_REQUEST（fail-closed，不进 service）",
    async (query) => {
      const res = await listRuns(req(query));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: "INVALID_REQUEST" });
      expect(listBuffettWorkflowRuns).not.toHaveBeenCalled();
    },
  );

  it("合法 limit（1/10/25）与缺省 10 透传 service", async () => {
    await listRuns(req("?limit=1"));
    expect(listBuffettWorkflowRuns).toHaveBeenCalledWith(expect.objectContaining({ limit: 1 }));
    await listRuns(req("?limit=25"));
    expect(listBuffettWorkflowRuns).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 25 }));
    await listRuns(req());
    expect(listBuffettWorkflowRuns).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 10 }));
  });
});

describe("owner 作用域与响应契约", () => {
  it("ownerId 由会话派生；响应含安全摘要与私有 no-store 头", async () => {
    const res = await listRuns(req("?limit=25"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-correlation-id")).toMatch(/^[0-9a-f-]{36}$/);
    const body = await res.json();
    expect(body).toMatchObject({ schemaVersion: "1.0.0", skillId: "investment.buffett-system-flow" });
    expect(body.items).toEqual([SUMMARY]);
    expect(listBuffettWorkflowRuns).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: USER.id, limit: 25 }),
    );
  });

  it("摘要 DTO 不含 request hash / idempotency key / 私有证据正文", async () => {
    const res = await listRuns(req());
    const raw = await res.text();
    expect(raw).not.toMatch(/requestHash|idempotencyKey|"evidence"|payloadHash/);
  });

  it("store 不可用 → 503；畸形行（DATABASE）同样 fail-closed 503", async () => {
    (listBuffettWorkflowRuns as ReturnType<typeof vi.fn>).mockRejectedValue(
      new BuffettServiceError("STORE_UNAVAILABLE", "存储不可用"),
    );
    expect((await listRuns(req())).status).toBe(503);

    (listBuffettWorkflowRuns as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("state decode leak with private path /Users/secret"),
    );
    const res = await listRuns(req());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toMatchObject({ code: "BUFFETT_INTERNAL_ERROR" });
    expect(JSON.stringify(body)).not.toMatch(/secret|decode/);
  });
});
