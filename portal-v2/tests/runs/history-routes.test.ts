import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth-server", async (original) => {
  const actual = await original<typeof import("@/lib/auth-server")>();
  return { ...actual, requireUser: vi.fn(), assertEntitled: vi.fn() };
});

const ownerStore = { listOwn: vi.fn(), getOwn: vi.fn() };
const adminStore = { listAdmin: vi.fn(), getAdmin: vi.fn() };
const writer = { synthetic: true };
vi.mock("@/lib/runs/server", () => ({
  consumeRunRateLimit: vi.fn(async () => true),
  serverOwnerRunHistory: vi.fn(async () => ownerStore),
  serverAdminRunHistory: vi.fn(() => adminStore),
  serverRunStore: vi.fn(() => writer),
}));
vi.mock("@/lib/runs/history", async (original) => {
  const actual = await original<typeof import("@/lib/runs/history")>();
  return { ...actual, replayRun: vi.fn() };
});

import { assertEntitled, requireUser } from "@/lib/auth-server";
import { replayRun } from "@/lib/runs/history";
import { consumeRunRateLimit } from "@/lib/runs/server";
import { GET as listRuns } from "@/app/api/runs/route";
import { GET as getRun } from "@/app/api/runs/[runId]/route";
import { POST as replay } from "@/app/api/runs/[runId]/replay/route";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const RUN_ID = "20000000-0000-4000-8000-000000000001";
const RUN_ID_2 = "20000000-0000-4000-8000-000000000002";
const listItem = {
  id: RUN_ID,
  userId: USER_ID,
  modelId: "income-hold",
  modelName: "收益型物业持有",
  modelVersion: "0.9.0",
  status: "succeeded",
  createdAt: "2026-08-02T00:00:00.000Z",
  resultDisplaySummary: { levered_irr: 0.2 },
  provenanceStatus: "not_applicable",
  replayOfRunId: null,
  replayResult: "not_requested",
};

function detail(overrides: Record<string, unknown> = {}) {
  return {
    ...listItem,
    versionStatus: "active",
    engineArtifactDigest: "sha256:" + "a".repeat(64),
    completedAt: "2026-08-02T00:00:01.000Z",
    submittedInput: {}, effectiveInput: {}, defaultsApplied: {}, effectiveConfig: {},
    result: { outputs: {}, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] },
    inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0",
    hashes: {
      request: "sha256:" + "1".repeat(64), input: "sha256:" + "2".repeat(64),
      output: "sha256:" + "3".repeat(64), config: "sha256:" + "4".repeat(64),
      snapshots: "sha256:" + "5".repeat(64), provenance: "sha256:" + "6".repeat(64),
      executionManifest: "sha256:" + "7".repeat(64),
    },
    missingProvenance: [], runtimeManifest: {}, replayDiff: [], replayUnavailableReason: null,
    errorCode: null, errorStage: null, safeErrorMessage: null,
    skillId: null, runtimeKind: "model", parentRunId: null, context: null,
    versionTuple: null, checks: [], warnings: [], sourceReferences: [], workflowRevision: null,
    ...overrides,
  };
}

describe("run history routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RUN_HISTORY_ENABLED = "true";
    process.env.RUN_REPLAY_ENABLED = "true";
    (requireUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: USER_ID, role: "owner", status: "active", tier: "free",
    });
    (assertEntitled as ReturnType<typeof vi.fn>).mockResolvedValue({ id: USER_ID });
    (consumeRunRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(true);
  });
  afterEach(() => {
    delete process.env.RUN_HISTORY_ENABLED;
    delete process.env.RUN_REPLAY_ENABLED;
  });

  it("feature-gates reads after authentication", async () => {
    process.env.RUN_HISTORY_ENABLED = "false";
    const response = await listRuns(new NextRequest("http://x/api/runs"));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "RUN_HISTORY_DISABLED", retriable: false });
    expect(ownerStore.listOwn).not.toHaveBeenCalled();
  });

  it("returns an owner-scoped stable page with private/no-store headers", async () => {
    ownerStore.listOwn.mockResolvedValue([listItem, { ...listItem, id: RUN_ID_2 }]);
    const response = await listRuns(new NextRequest("http://x/api/runs?modelId=income-hold&limit=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = await response.json();
    expect(body).toMatchObject({ schemaVersion: "1.0.0", scope: "self", items: [listItem] });
    expect(body.nextCursor).toEqual(expect.any(String));
    expect(ownerStore.listOwn).toHaveBeenCalledWith(expect.objectContaining({
      modelId: "income-hold", limit: 1,
    }));
    expect(adminStore.listAdmin).not.toHaveBeenCalled();
  });

  it("rejects malformed cursors instead of restarting at page one", async () => {
    const response = await listRuns(new NextRequest("http://x/api/runs?cursor=not-a-cursor"));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_CURSOR" });
    expect(ownerStore.listOwn).not.toHaveBeenCalled();
  });

  it("enforces the per-user history bound before reading private rows", async () => {
    (consumeRunRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    const response = await listRuns(new NextRequest("http://x/api/runs"));
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: "RATE_LIMITED", retriable: true });
    expect(ownerStore.listOwn).not.toHaveBeenCalled();
  });

  it("fails closed if the shared limiter is unavailable", async () => {
    (consumeRunRateLimit as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("counter offline"));
    const response = await listRuns(new NextRequest("http://x/api/runs"));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ code: "RUN_HISTORY_UNAVAILABLE", retriable: true });
    expect(ownerStore.listOwn).not.toHaveBeenCalled();
  });

  it("requires an allowlisted purpose for every Admin cross-owner list", async () => {
    (requireUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: USER_ID, role: "admin", status: "active", tier: "free",
    });
    const denied = await listRuns(new NextRequest("http://x/api/runs"));
    expect(denied.status).toBe(400);
    expect(await denied.json()).toMatchObject({ code: "PURPOSE_REQUIRED" });

    adminStore.listAdmin.mockResolvedValue([listItem]);
    const allowed = await listRuns(new NextRequest("http://x/api/runs?purposeCode=reproducibility_audit"));
    expect(allowed.status).toBe(200);
    expect(adminStore.listAdmin).toHaveBeenCalledWith(
      USER_ID, "reproducibility_audit", expect.any(String), expect.any(Object),
    );
  });

  it("returns only an authorized detail and never caches its payload", async () => {
    ownerStore.getOwn.mockResolvedValue(detail());
    const response = await getRun(new NextRequest(`http://x/api/runs/${RUN_ID}`), {
      params: Promise.resolve({ runId: RUN_ID }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ run: { id: RUN_ID, modelVersion: "0.9.0" } });
    expect(ownerStore.getOwn).toHaveBeenCalledWith(USER_ID, RUN_ID);
  });

  it("does not let Admin replay a cross-owner run visible through inspection", async () => {
    (requireUser as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: USER_ID, role: "admin", status: "active", tier: "free",
    });
    ownerStore.getOwn.mockResolvedValue(null);
    adminStore.getAdmin.mockResolvedValue(detail({ userId: "another-owner" }));
    const response = await replay(new NextRequest(`http://x/api/runs/${RUN_ID}/replay`, {
      method: "POST", body: JSON.stringify({ idempotencyKey: "replay:route-0001" }),
    }), { params: Promise.resolve({ runId: RUN_ID }) });
    expect(response.status).toBe(404);
    expect(adminStore.getAdmin).not.toHaveBeenCalled();
    expect(replayRun).not.toHaveBeenCalled();
  });

  it("replays an owned, entitled run with a required client idempotency key", async () => {
    ownerStore.getOwn.mockResolvedValue(detail());
    (replayRun as ReturnType<typeof vi.fn>).mockResolvedValue({
      runId: RUN_ID_2, modelId: "income-hold", modelVersion: "0.9.0",
      replayResult: "identical", diff: [], result: { outputs: {} },
    });
    const response = await replay(new NextRequest(`http://x/api/runs/${RUN_ID}/replay`, {
      method: "POST", body: JSON.stringify({ idempotencyKey: "replay:route-0002" }),
    }), { params: Promise.resolve({ runId: RUN_ID }) });
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(assertEntitled).toHaveBeenCalledWith("model", "income-hold");
    expect(replayRun).toHaveBeenCalledWith(expect.objectContaining({
      userId: USER_ID, idempotencyKey: "replay:route-0002", original: expect.objectContaining({ id: RUN_ID }),
    }));
  });
});
