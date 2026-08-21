// 复审修复 Fix-2 契约测试：durable model run 路由必须把计算出的 BLTH 审计
// envelope（skillId / runtimeKind / context / versionTuple / checks / warnings /
// sourceReferences，及适用时的 parentRunId）持久化进共享存储（migration 0010 列），
// 且所有权边界（IDOR）在路由/service 两层保持：调用者只能读写自己的 run。

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-server", async (original) => {
  const actual = await original<typeof import("@/lib/auth-server")>();
  return { ...actual, assertModelAccess: vi.fn() };
});

const recordedRows: unknown[] = [];

vi.mock("@/lib/runs/server", () => ({
  consumeRunRateLimit: vi.fn(async () => true),
  serverRunStore: vi.fn(() => ({
    findByIdempotency: async () => null,
    probeActiveVersion: async (modelId: string) => (modelId === "blth-dcf" ? "1.1.0" : "0.9.0"),
    record: async (row: unknown) => {
      recordedRows.push(row);
      const r = row as {
        requestHash: string; result: unknown; modelId: string; expectedVersion: string;
      };
      return {
        id: `30000000-0000-8000-8000-${String(recordedRows.length).padStart(12, "0")}`,
        modelId: r.modelId,
        modelVersion: r.expectedVersion,
        status: "succeeded" as const,
        requestHash: r.requestHash,
        createdAt: "2026-08-20T00:00:00.000Z",
        result: r.result,
        provenanceStatus: "not_applicable" as const,
        replayResult: "not_requested" as const,
        replayDiff: [],
        replayUnavailableReason: null,
        errorCode: null,
        safeErrorMessage: null,
      };
    },
  })),
}));

import { assertModelAccess } from "@/lib/auth-server";
import { POST } from "@/app/api/models/[modelId]/runs/route";
import { getActiveRelease } from "@/lib/engine/versions";
import { replayRun, type RunDetail } from "@/lib/runs/history";
import type { RecordRunInput } from "@/lib/runs/service";
import { computeBlthDcf } from "@/lib/engine/models/blth-dcf/compute";
import { BLTH_DEFAULTS } from "@/lib/engine/models/blth-dcf/defaults";
import { toLegacyBlth100Result } from "@/lib/engine/models/blth-dcf/legacy-1.0.0";
import { canonicalDigest } from "@/lib/engine/digest";

const USER_ID = "10000000-0000-8000-8000-000000000001";

function request(body: unknown, modelId = "blth-dcf") {
  return new Request(`http://x/api/models/${modelId}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function lastRow(): RecordRunInput {
  return recordedRows[recordedRows.length - 1] as RecordRunInput;
}

describe("POST /api/models/blth-dcf/runs — 审计 envelope 持久化（Fix-2）", () => {
  beforeEach(() => {
    recordedRows.length = 0;
    process.env.RUN_PERSISTENCE_ENABLED = "true";
    (assertModelAccess as ReturnType<typeof vi.fn>).mockResolvedValue({ id: USER_ID, status: "active", role: "owner", tier: "pro" });
  });
  afterEach(() => {
    delete process.env.RUN_PERSISTENCE_ENABLED;
  });

  it("从计算结果派生并持久化 skillId/runtimeKind/context/versionTuple/checks/warnings/sourceReferences", async () => {
    const res = await POST(request({
      idempotencyKey: "blth-audit-route-0001",
      inputs: {},
      context: { valuationDate: "2026-08-20", entityId: "blth", currency: "CNY", unit: "CNY/share" },
    }) as never, { params: Promise.resolve({ modelId: "blth-dcf" }) });
    expect(res.status).toBe(201);

    const row = lastRow();
    const release = getActiveRelease("blth-dcf")!;
    expect(row.skillId).toBe("equity.blth-dcf");
    expect(row.runtimeKind).toBe("model");
    expect(row.context).toMatchObject({ entityId: "blth", currency: "CNY", unit: "CNY/share" });
    expect(row.versionTuple).toMatchObject({
      skillVersion: "0.1.0",
      engineVersion: release.version,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      releaseDigest: release.engineArtifactDigest,
    });
    const checks = row.checks as { id: string; scope: string }[];
    expect(checks.map((c) => c.id)).toContain("run.wacc_gt_g");
    expect(new Set(checks.map((c) => c.scope))).toEqual(new Set(["source", "engine", "run"]));
    expect((row.warnings as { code: string }[]).map((w) => w.code)).toContain("TERMINAL_VALUE_CONCENTRATION");
    expect((row.sourceReferences as { id: string }[]).map((s) => s.id)).toContain("blth-v6.38-xlsx");
    // 黄金输出零漂移地进入共享存储。
    expect(row.result!.outputs.per_share).toBeCloseTo(57.212, 3);
  });

  it("带 parentRunId 的请求（Buffett handoff）把父运行关系写入同一记录", async () => {
    const res = await POST(request({
      idempotencyKey: "blth-audit-route-0002",
      inputs: {},
      parentRunId: "20000000-0000-8000-8000-000000000042",
    }) as never, { params: Promise.resolve({ modelId: "blth-dcf" }) });
    expect(res.status).toBe(201);
    expect(lastRow().parentRunId).toBe("20000000-0000-8000-8000-000000000042");
    expect(lastRow().skillId).toBe("equity.blth-dcf");
  });

  it("WACC ≤ g 在 durable 边界返回 typed WACC_NOT_GREATER_THAN_G（不落库结果）", async () => {
    const res = await POST(request({
      idempotencyKey: "blth-audit-route-0003",
      inputs: { wacc: 0.08, g: 0.09 },
    }) as never, { params: Promise.resolve({ modelId: "blth-dcf" }) });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string; details?: string[] };
    expect(body.code).toBe("WACC_NOT_GREATER_THAN_G");
    expect(body.details?.join("; ")).toContain("WACC 必须大于永续增长率");
    // 校验失败不产生成功 run 记录。
    expect(recordedRows).toHaveLength(0);
  });

  it("无 skill 映射的模型不受影响（income-hold 不带 skill 元数据，行为不变）", async () => {
    const res = await POST(request({ idempotencyKey: "blth-audit-route-0004", inputs: {} }, "income-hold") as never, {
      params: Promise.resolve({ modelId: "income-hold" }),
    });
    expect(res.status).toBe(201);
    const row = lastRow();
    expect(row.skillId).toBeUndefined();
    expect(row.checks).toBeUndefined();
  });
});

describe("durable 边界 IDOR（所有权）", () => {
  it("其他用户不能 replay 他人的 run：userId 不匹配 → RUN_NOT_FOUND，不触发计算/落库", async () => {
    const effectiveInput = { ...BLTH_DEFAULTS };
    const legacy = toLegacyBlth100Result(computeBlthDcf({ ...BLTH_DEFAULTS }));
    const original: RunDetail = {
      id: "20000000-0000-8000-8000-000000000099",
      userId: "50000000-0000-8000-8000-000000000005", // 他人
      modelId: "blth-dcf",
      modelName: "百利天恒 综合 DCF 估值",
      modelVersion: "1.1.0",
      versionStatus: "active",
      engineArtifactDigest: getActiveRelease("blth-dcf")!.engineArtifactDigest,
      status: "succeeded",
      createdAt: "2026-08-20T00:00:00.000Z",
      completedAt: null,
      submittedInput: {},
      effectiveInput,
      defaultsApplied: { ...effectiveInput },
      effectiveConfig: {},
      result: legacy,
      resultDisplaySummary: legacy.outputs,
      inputSchemaVersion: "1.0.0",
      outputSchemaVersion: "1.0.0",
      hashes: {
        request: "sha256:" + "0".repeat(64),
        input: await canonicalDigest(effectiveInput),
        output: await canonicalDigest(legacy),
        config: "sha256:" + "0".repeat(64),
        snapshots: "sha256:" + "0".repeat(64),
        provenance: "sha256:" + "0".repeat(64),
        executionManifest: "sha256:" + "0".repeat(64),
      },
      provenanceStatus: "not_applicable",
      missingProvenance: [],
      runtimeManifest: {},
      replayOfRunId: null,
      replayResult: "not_requested",
      replayDiff: [],
      replayUnavailableReason: null,
      errorCode: null,
      errorStage: null,
      safeErrorMessage: null,
      skillId: "equity.blth-dcf",
      runtimeKind: "model",
      parentRunId: null,
      context: null,
      versionTuple: null,
      checks: [],
      warnings: [],
      sourceReferences: [],
      workflowRevision: null,
    };
    await expect(
      replayRun({
        original,
        userId: USER_ID, // 攻击者
        idempotencyKey: "blth-audit-idor-0001",
        correlationId: "corr-idor",
        store: {
          findByIdempotency: async () => null,
          probeActiveVersion: async () => "1.1.0",
          record: async () => {
            throw new Error("must not record");
          },
        },
      }),
    ).rejects.toMatchObject({ code: "RUN_NOT_FOUND", httpStatus: 404 });
  });
});
