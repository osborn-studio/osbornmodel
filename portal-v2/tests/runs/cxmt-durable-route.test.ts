// WP-29：cxmt-double-band@1.0.0 发布后的 durable run 端到端契约（路由 + 服务）。
//  - POST /api/models/cxmt-double-band/runs：黄金锚点（cycle 18.892520063051634 /
//    paradigm 24.2112032700109）、sourceReferences、skill/版本元组（skill 0.1.0 /
//    engine 1.0.0 / sourceModelVersion CXMT V7.4）、生效输入、内容哈希全部持久化；
//  - durable 边界的跨字段错误保持稳定（422 WACC_NOT_GREATER_THAN_G，不落库）；
//  - 所有权边界（IDOR）：他人 run 的 replay → RUN_NOT_FOUND；
//  - 历史详情路由回读完整 skill 元数据；replayRun 逐位重放 → identical。

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-server", async (original) => {
  const actual = await original<typeof import("@/lib/auth-server")>();
  return { ...actual, assertModelAccess: vi.fn(), requireUser: vi.fn() };
});

const recordedRows: unknown[] = [];

vi.mock("@/lib/runs/server", () => ({
  consumeRunRateLimit: vi.fn(async () => true),
  serverRunStore: vi.fn(() => ({
    findByIdempotency: async () => null,
    probeActiveVersion: async (modelId: string) => (modelId === "cxmt-double-band" ? "1.0.0" : "0.9.0"),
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
        createdAt: "2026-08-21T00:00:00.000Z",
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
  serverOwnerRunHistory: vi.fn(),
  serverAdminRunHistory: vi.fn(),
}));

import { assertModelAccess, requireUser } from "@/lib/auth-server";
import { POST as postRun } from "@/app/api/models/[modelId]/runs/route";
import { GET as getRunDetail } from "@/app/api/runs/[runId]/route";
import { getActiveRelease } from "@/lib/engine/versions";
import { getModel } from "@/lib/engine/registry";
import { initialValues } from "@/lib/models/workbench/logic";
import { replayRun, type RunDetail } from "@/lib/runs/history";
import type { RecordRunInput, RunStore, StoredRun } from "@/lib/runs/service";
import { computeCxmtWorkbench, cxmtSourceReferences } from "@/lib/engine/models/cxmt-double-band/model";
import { canonicalDigest } from "@/lib/engine/digest";

const USER_ID = "10000000-0000-8000-8000-000000000001";

function request(body: unknown, modelId = "cxmt-double-band") {
  return new Request(`http://x/api/models/${modelId}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function lastRow(): RecordRunInput {
  return recordedRows[recordedRows.length - 1] as RecordRunInput;
}

function cxmtDefaults(): Record<string, number | string> {
  return initialValues(getModel("cxmt-double-band")!.inputs);
}

describe("POST /api/models/cxmt-double-band/runs — durable run 端到端", () => {
  beforeEach(() => {
    recordedRows.length = 0;
    process.env.RUN_PERSISTENCE_ENABLED = "true";
    (assertModelAccess as ReturnType<typeof vi.fn>).mockResolvedValue({ id: USER_ID, status: "active", role: "owner", tier: "pro" });
  });
  afterEach(() => {
    delete process.env.RUN_PERSISTENCE_ENABLED;
    delete process.env.RUN_HISTORY_ENABLED;
  });

  it("持久化黄金锚点、sourceReferences、skill/版本元组、生效输入与内容哈希", async () => {
    const res = await postRun(request({
      idempotencyKey: "cxmt-durable-route-0001",
      inputs: {},
    }) as never, { params: Promise.resolve({ modelId: "cxmt-double-band" }) });
    expect(res.status).toBe(201);
    const json = (await res.json()) as { runId: string; modelVersion: string };
    expect(json.modelVersion).toBe("1.0.0");

    const row = lastRow();
    const release = getActiveRelease("cxmt-double-band")!;
    expect(row.expectedVersion).toBe("1.0.0");
    // skill / 版本元组（registry 单一来源：skill 0.1.0 / engine 1.0.0 / CXMT V7.4）。
    expect(row.skillId).toBe("equity.cxmt-double-band");
    expect(row.runtimeKind).toBe("model");
    expect(row.versionTuple).toMatchObject({
      skillVersion: "0.1.0",
      engineVersion: release.version,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      sourceModelVersion: "CXMT V7.4",
      releaseDigest: release.engineArtifactDigest,
    });
    // 黄金锚点逐位持久化（与直接引擎调用完全一致，另钉任务书常量）。
    const direct = computeCxmtWorkbench(cxmtDefaults());
    expect(row.result!.outputs.cyclePerShare).toBe(direct.outputs.cyclePerShare);
    expect(row.result!.outputs.paradigmPerShare).toBe(direct.outputs.paradigmPerShare);
    expect(row.result!.outputs.cyclePerShare).toBeCloseTo(18.892520063051634, 12);
    expect(row.result!.outputs.paradigmPerShare).toBeCloseTo(24.2112032700109, 12);
    expect(row.result!.outputs.bandLower).toBeCloseTo(18.892520063051634, 12);
    expect(row.result!.outputs.bandUpper).toBeCloseTo(24.2112032700109, 12);
    // sourceReferences = 适配器冻结的 provenance 派生（含校验和与嵌套元数据）。
    expect(row.sourceReferences).toEqual(cxmtSourceReferences());
    // 源审计检查持久化（BS 平衡 / WACC 带外为非阻断 fail）。
    const checks = row.checks as { id: string; scope: string }[];
    expect(checks.map((c) => c.id)).toContain("source.cxmt_main_bs_balance");
    expect(checks.map((c) => c.id)).toContain("source.wacc_reasonability_band");
    // 生效输入：canonical 默认向量（全部 11 个扁平字段）。
    expect(row.effectiveInput).toEqual(cxmtDefaults());
    // 内容哈希：sha256:64hex（request/input/output/config）。
    expect(row.requestHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(row.inputHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(row.outputHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(row.configHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("durable 边界错误稳定：cycle WACC ≤ g → 422 WACC_NOT_GREATER_THAN_G（不落库）", async () => {
    const res = await postRun(request({
      idempotencyKey: "cxmt-durable-route-0002",
      inputs: { ...cxmtDefaults(), cycle_wacc: 0.08, cycle_g: 0.09 },
    }) as never, { params: Promise.resolve({ modelId: "cxmt-double-band" }) });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { code: string; details?: string[] };
    expect(body.code).toBe("WACC_NOT_GREATER_THAN_G");
    expect(body.details?.join("; ")).toContain("cycle_wacc");
    expect(recordedRows).toHaveLength(0);
  });
});

describe("durable 边界 IDOR（所有权）", () => {
  it("其他用户不能 replay 他人的 cxmt run：userId 不匹配 → RUN_NOT_FOUND，不触发计算/落库", async () => {
    const original = await cxmtRunDetail();
    original.userId = "50000000-0000-8000-8000-000000000005"; // 他人
    await expect(
      replayRun({
        original,
        userId: USER_ID, // 攻击者
        idempotencyKey: "cxmt-durable-idor-0001",
        correlationId: "corr-idor",
        store: {
          findByIdempotency: async () => null,
          probeActiveVersion: async () => "1.0.0",
          record: async () => {
            throw new Error("must not record");
          },
        },
      }),
    ).rejects.toMatchObject({ code: "RUN_NOT_FOUND", httpStatus: 404 });
  });
});

describe("历史详情 + 逐位重放", () => {
  beforeEach(() => {
    process.env.RUN_HISTORY_ENABLED = "true";
    (requireUser as ReturnType<typeof vi.fn>).mockResolvedValue({ id: USER_ID, status: "active", role: "user", tier: "pro" });
  });
  afterEach(() => {
    delete process.env.RUN_HISTORY_ENABLED;
  });

  it("GET /api/runs/:id 回读完整 skill 元数据与锚点（owner 授权）", async () => {
    const detail = await cxmtRunDetail();
    const { serverOwnerRunHistory } = await import("@/lib/runs/server");
    (serverOwnerRunHistory as ReturnType<typeof vi.fn>).mockResolvedValue({ getOwn: async () => detail });
    const res = await getRunDetail(new Request(`http://x/api/runs/${detail.id}`) as never, {
      params: Promise.resolve({ runId: detail.id }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { run: RunDetail };
    expect(json.run.modelId).toBe("cxmt-double-band");
    expect(json.run.modelVersion).toBe("1.0.0");
    expect(json.run.skillId).toBe("equity.cxmt-double-band");
    expect(json.run.versionTuple).toMatchObject({ skillVersion: "0.1.0", engineVersion: "1.0.0", sourceModelVersion: "CXMT V7.4" });
    expect(json.run.result!.outputs.cyclePerShare).toBeCloseTo(18.892520063051634, 12);
    expect(json.run.result!.outputs.paradigmPerShare).toBeCloseTo(24.2112032700109, 12);
  });

  it("replayRun：同版本逐位重放 → identical（无出站网络，结果与原 run 逐位相等）", async () => {
    const original = await cxmtRunDetail();
    const store: RunStore = {
      findByIdempotency: vi.fn(async () => null),
      probeActiveVersion: vi.fn(async () => "1.0.0"),
      record: vi.fn(async (row): Promise<StoredRun> => ({
        id: "30000000-0000-8000-8000-0000000000f1",
        modelId: row.modelId,
        modelVersion: row.expectedVersion,
        status: row.status,
        requestHash: row.requestHash,
        createdAt: "2026-08-21T00:01:00.000Z",
        result: row.result,
        provenanceStatus: row.provenanceStatus,
        replayResult: row.replayResult,
        replayDiff: row.replayDiff ?? [],
        replayUnavailableReason: row.replayUnavailableReason ?? null,
        errorCode: row.errorCode,
        safeErrorMessage: row.safeErrorMessage,
      })),
    };
    const originalFetch = globalThis.fetch;
    const forbidden = vi.fn(async () => { throw new Error("network forbidden"); });
    globalThis.fetch = forbidden as typeof fetch;
    try {
      const out = await replayRun({
        original, userId: USER_ID, idempotencyKey: "cxmt-replay-0001",
        correlationId: "corr-replay", store,
      });
      expect(out.replayResult).toBe("identical");
      expect(out.diff).toEqual([]);
      expect(forbidden).not.toHaveBeenCalled();
      // 字节级一致：重放结果与原 run 的 result 深度相等（含全部嵌套路径/审计）。
      expect(out.result).toEqual(original.result);
      expect(store.record).toHaveBeenCalledWith(expect.objectContaining({
        expectedVersion: "1.0.0",
        replayOfRunId: original.id,
        replayResult: "identical",
        replayDiff: [],
      }));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

/** 构造一条 cxmt 1.0.0 的 RunDetail（与 history-service.test.ts 同构）。 */
async function cxmtRunDetail(): Promise<RunDetail> {
  const model = getModel("cxmt-double-band")!;
  const release = getActiveRelease(model.id)!;
  const effectiveInput = initialValues(model.inputs);
  const result = computeCxmtWorkbench(effectiveInput);
  const defaultsApplied = { ...effectiveInput };
  const effectiveConfig = {
    canonicalization: "jcs-v8-v1",
    currency: model.currency,
    featureFlags: [],
    roundingPolicy: "native-model",
  };
  return {
    id: "20000000-0000-8000-8000-0000000000c1",
    userId: USER_ID,
    modelId: model.id,
    modelName: model.name,
    modelVersion: release.version,
    versionStatus: "active",
    engineArtifactDigest: release.engineArtifactDigest,
    status: "succeeded",
    createdAt: "2026-08-21T00:00:00.000Z",
    completedAt: "2026-08-21T00:00:01.000Z",
    submittedInput: {},
    effectiveInput,
    defaultsApplied,
    effectiveConfig,
    result,
    resultDisplaySummary: result.outputs,
    inputSchemaVersion: release.inputSchemaVersion,
    outputSchemaVersion: release.outputSchemaVersion,
    hashes: {
      request: await canonicalDigest({ dataSnapshots: [], inputs: {}, modelId: model.id }),
      input: await canonicalDigest(effectiveInput),
      output: await canonicalDigest(result),
      config: await canonicalDigest(effectiveConfig),
      snapshots: await canonicalDigest([]),
      provenance: await canonicalDigest({ defaultsApplied, status: "not_applicable" }),
      executionManifest: "sha256:" + "b".repeat(64),
    },
    provenanceStatus: "not_applicable",
    missingProvenance: [],
    runtimeManifest: {
      engineArtifactDigest: release.engineArtifactDigest,
      sharedEngineDigest: release.sharedEngineDigest,
      releaseSourceCommitSha: release.sourceCommitSha,
      applicationCommitSha: release.sourceCommitSha,
      deploymentReference: "test",
      runtime: "edge-v8",
    },
    replayOfRunId: null,
    replayResult: "not_requested",
    replayDiff: [],
    replayUnavailableReason: null,
    errorCode: null,
    errorStage: null,
    safeErrorMessage: null,
    skillId: "equity.cxmt-double-band",
    runtimeKind: "model",
    parentRunId: null,
    context: null,
    versionTuple: {
      skillVersion: "0.1.0",
      engineVersion: release.version,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      sourceModelVersion: "CXMT V7.4",
      releaseDigest: release.engineArtifactDigest,
    },
    checks: [],
    warnings: [],
    sourceReferences: [],
    workflowRevision: null,
  };
}
