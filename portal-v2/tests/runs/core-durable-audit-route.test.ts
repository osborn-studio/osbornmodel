// WP-23 契约测试：durable model run 路由必须把计算出的 valuation-model-core
// 审计 envelope（skillId / runtimeKind / context / versionTuple / checks /
// warnings / sourceReferences，及适用时的 parentRunId）持久化进共享存储
//（migration 0010 列），且所有权边界（IDOR）在 service/replay 两层保持。
// 同时覆盖 history/replay：registry（带审计层）确定性重放 → identical。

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
    probeActiveVersion: async (modelId: string) => (modelId === "valuation-model-core" ? "0.10.0" : "0.9.0"),
    record: async (row: unknown) => {
      recordedRows.push(row);
      const r = row as {
        requestHash: string; result: unknown; modelId: string; expectedVersion: string;
      };
      return {
        id: `40000000-0000-8000-8000-${String(recordedRows.length).padStart(12, "0")}`,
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
import { getModel } from "@/lib/engine/registry";
import { VALUATION_MODEL_CORE_DEFAULTS } from "@/lib/engine/models/valuation-model-core";
import { canonicalDigest } from "@/lib/engine/digest";

const USER_ID = "10000000-0000-8000-8000-000000000001";

function request(body: unknown, modelId = "valuation-model-core") {
  return new Request(`http://x/api/models/${modelId}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function lastRow(): RecordRunInput {
  return recordedRows[recordedRows.length - 1] as RecordRunInput;
}

describe("POST /api/models/valuation-model-core/runs — 审计 envelope 持久化", () => {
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
      idempotencyKey: "core-audit-route-0001",
      inputs: {},
      context: { valuationDate: "2026-08-20", entityId: "valuation-model-core", currency: "CNY", unit: "CNY/share" },
    }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
    expect(res.status).toBe(201);

    const row = lastRow();
    const release = getActiveRelease("valuation-model-core")!;
    expect(row.skillId).toBe("equity.valuation-model-core");
    expect(row.runtimeKind).toBe("model");
    expect(row.context).toMatchObject({ entityId: "valuation-model-core", currency: "CNY", unit: "CNY/share" });
    expect(row.versionTuple).toMatchObject({
      skillVersion: "0.1.0",
      engineVersion: release.version,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      releaseDigest: release.engineArtifactDigest,
    });
    const checks = row.checks as { id: string; scope: string }[];
    expect(checks.map((c) => c.id)).toContain("engine.balance_sheet_delta");
    expect(new Set(checks.map((c) => c.scope))).toEqual(new Set(["source", "engine", "run"]));
    expect((row.warnings as { code: string }[]).map((w) => w.code)).toContain("SOURCE_WORKBOOK_BALANCE_CHECK");
    expect((row.sourceReferences as { id: string }[]).map((s) => s.id)).toContain("valuation-workbench-seven-sheet");
    // 数值零漂移地进入共享存储（与直算引擎一致）。
    expect(row.result!.outputs.perShare).toBe(
      getModel("valuation-model-core")!.compute({ ...VALUATION_MODEL_CORE_DEFAULTS }).outputs.perShare,
    );
  });

  it("真实 workbench 形状的提交（仅 inputs + idempotencyKey）也持久化默认 context 与完整版本元组（含 sourceModelVersion）", async () => {
    // WP-23 复审修复：不依赖测试 payload 显式携带 context/versionTuple——
    // 浏览器 workbench 的最小提交（ModelWorkbench 发送的形状）必须由路由补齐。
    const res = await POST(request({
      idempotencyKey: "core-workbench-minimal-0001",
      // 0.10.0：statement 模式六序列由服务端默认值补齐（内洽向量），最小提交仍可持久化。
      inputs: { mode: "statement" },
    }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
    expect(res.status).toBe(201);
    const row = lastRow();
    expect(row.context).toMatchObject({ entityId: "valuation-model-core", currency: "CNY", unit: "CNY/share" });
    // 完整身份/版本元组与 playground registry 单一来源一致（含 sourceModelVersion）。
    const release = getActiveRelease("valuation-model-core")!;
    expect(row.versionTuple).toMatchObject({
      skillVersion: "0.1.0",
      engineVersion: release.version,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      sourceModelVersion: "valuation_model.xlsx",
      releaseDigest: release.engineArtifactDigest,
    });
  });

  it("statement 模式同样持久化审计 envelope（勾稽校验通过，三表已交付）", async () => {
    const res = await POST(request({
      idempotencyKey: "core-audit-route-0002",
      inputs: { mode: "statement" },
    }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
    expect(res.status).toBe(201);
    const row = lastRow();
    expect(row.skillId).toBe("equity.valuation-model-core");
    const checks = row.checks as { id: string; status: string }[];
    expect(checks.find((c) => c.id === "run.statement_fcff_consistency")!.status).toBe("pass");
    // 0.10.0：statement 模式交付同一套三表日程，不再有 scope-limited 告警。
    expect((row.warnings as { code: string }[]).map((w) => w.code)).not.toContain("STATEMENT_MODE_SCOPE_LIMITED");
    expect(((row.result as unknown) as { schedules: { income: unknown[] } }).schedules.income).toHaveLength(5);
  });

  it("带 parentRunId 的请求（Buffett handoff）把父运行关系写入同一记录", async () => {
    const res = await POST(request({
      idempotencyKey: "core-audit-route-0003",
      inputs: {},
      parentRunId: "20000000-0000-8000-8000-000000000042",
    }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
    expect(res.status).toBe(201);
    expect(lastRow().parentRunId).toBe("20000000-0000-8000-8000-000000000042");
    expect(lastRow().skillId).toBe("equity.valuation-model-core");
  });

  it("WACC ≤ g 在 durable 边界返回 typed WACC_NOT_GREATER_THAN_G（不落库结果）", async () => {
    const res = await POST(request({
      idempotencyKey: "core-audit-route-0004",
      inputs: { wacc: 0.02, terminalGrowth: 0.025 },
    }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string; details?: string[] };
    expect(body.code).toBe("WACC_NOT_GREATER_THAN_G");
    expect(recordedRows).toHaveLength(0);
  });

  it("无 skill 映射的模型不受影响（income-hold 不带 skill 元数据，行为不变）", async () => {
    const res = await POST(request({ idempotencyKey: "core-audit-route-0005", inputs: {} }, "income-hold") as never, {
      params: Promise.resolve({ modelId: "income-hold" }),
    });
    expect(res.status).toBe(201);
    const row = lastRow();
    expect(row.skillId).toBeUndefined();
    expect(row.checks).toBeUndefined();
  });
});

describe("history/replay — valuation-model-core", () => {
  it("registry（带审计层）确定性重放 → identical（零 drift）", async () => {
    const effectiveInput = { ...VALUATION_MODEL_CORE_DEFAULTS };
    const result = getModel("valuation-model-core")!.compute({ ...effectiveInput });
    const release = getActiveRelease("valuation-model-core")!;
    const original: RunDetail = {
      id: "20000000-0000-8000-8000-000000000077",
      userId: USER_ID,
      modelId: "valuation-model-core",
      modelName: "通用估值核心 FCFF DCF",
      modelVersion: release.version,
      versionStatus: "active",
      engineArtifactDigest: release.engineArtifactDigest,
      status: "succeeded",
      createdAt: "2026-08-20T00:00:00.000Z",
      completedAt: null,
      submittedInput: {},
      effectiveInput,
      defaultsApplied: { ...effectiveInput },
      effectiveConfig: {},
      result,
      resultDisplaySummary: result.outputs,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      hashes: {
        request: "sha256:" + "0".repeat(64),
        input: await canonicalDigest(effectiveInput),
        output: await canonicalDigest(result),
        config: await canonicalDigest({}),
        snapshots: await canonicalDigest([]),
        provenance: await canonicalDigest({ defaultsApplied: { ...effectiveInput }, status: "not_applicable" }),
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
      skillId: "equity.valuation-model-core",
      runtimeKind: "model",
      parentRunId: null,
      context: null,
      versionTuple: null,
      checks: [],
      warnings: [],
      sourceReferences: [],
      workflowRevision: null,
    };
    const replayed = await replayRun({
      original,
      userId: USER_ID,
      idempotencyKey: "core-replay-0001",
      correlationId: "corr-core-replay",
      store: {
        findByIdempotency: async () => null,
        probeActiveVersion: async () => release.version,
        record: async (row) => ({
          id: "40000000-0000-8000-8000-0000000099",
          modelId: row.modelId,
          modelVersion: row.expectedVersion,
          status: "succeeded" as const,
          requestHash: row.requestHash,
          createdAt: "2026-08-20T00:00:00.000Z",
          result: row.result,
          provenanceStatus: "not_applicable" as const,
          replayResult: "not_requested" as const,
          replayDiff: [],
          replayUnavailableReason: null,
          errorCode: null,
          safeErrorMessage: null,
        }),
      },
    });
    expect(replayed.replayResult).toBe("identical");
    expect(replayed.diff).toEqual([]);
  });

  it("其他用户不能 replay 他人的 run：userId 不匹配 → RUN_NOT_FOUND，不触发计算/落库", async () => {
    const effectiveInput = { ...VALUATION_MODEL_CORE_DEFAULTS };
    const release = getActiveRelease("valuation-model-core")!;
    const original: RunDetail = {
      id: "20000000-0000-8000-8000-000000000098",
      userId: "50000000-0000-8000-8000-000000000005", // 他人
      modelId: "valuation-model-core",
      modelName: "通用估值核心 FCFF DCF",
      modelVersion: release.version,
      versionStatus: "active",
      engineArtifactDigest: release.engineArtifactDigest,
      status: "succeeded",
      createdAt: "2026-08-20T00:00:00.000Z",
      completedAt: null,
      submittedInput: {},
      effectiveInput,
      defaultsApplied: { ...effectiveInput },
      effectiveConfig: {},
      result: getModel("valuation-model-core")!.compute({ ...effectiveInput }),
      resultDisplaySummary: null,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      hashes: {
        request: "sha256:" + "0".repeat(64),
        input: await canonicalDigest(effectiveInput),
        output: "sha256:" + "1".repeat(64),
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
      skillId: "equity.valuation-model-core",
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
        idempotencyKey: "core-audit-idor-0001",
        correlationId: "corr-core-idor",
        store: {
          findByIdempotency: async () => null,
          probeActiveVersion: async () => release.version,
          record: async () => {
            throw new Error("must not record");
          },
        },
      }),
    ).rejects.toMatchObject({ code: "RUN_NOT_FOUND", httpStatus: 404 });
  });
});
