// 复审修复 Fix-1 回归 fixture：blth-dcf 不可变 1.0.0 + 新冻结 1.1.0 的
// 版本路由 replay、legacy 结果形状投影、黄金零漂移与迁移不可变。
// （迁移文本断言见 tests/migration-immutability.test.ts；场景 source-check
//   见 tests/blth-dcf.hardening.test.ts。）

import { describe, expect, it, vi } from "vitest";
import { canonicalDigest } from "@/lib/engine/digest";
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease, getRelease, resolveModule } from "@/lib/engine/versions";
import {
  BLTH_GOLDEN_EV,
  BLTH_GOLDEN_PER_SHARE,
  BLTH_GOLDEN_TERMINAL_SHARE,
} from "@/lib/engine/models/blth-dcf/audit";
import { computeBlthDcf } from "@/lib/engine/models/blth-dcf/compute";
import { BLTH_DEFAULTS } from "@/lib/engine/models/blth-dcf/defaults";
import { toLegacyBlth100Result } from "@/lib/engine/models/blth-dcf/legacy-1.0.0";
import { BLTH_DCF_SKILL_ID, getPlayground } from "@/lib/playground/registry";
import { HistoryError, replayRun, type RunDetail } from "@/lib/runs/history";
import type { RunStore, StoredRun } from "@/lib/runs/service";

const USER_ID = "10000000-0000-8000-8000-000000000001";
const RUN_ID = "20000000-0000-8000-8000-000000000001";

const model = getModel("blth-dcf")!;
const active = getActiveRelease("blth-dcf")!;
const frozen = getRelease("blth-dcf", "1.0.0")!;

const effectiveInput = Object.fromEntries(
  Object.entries(BLTH_DEFAULTS).map(([key, value]) => [key, value as number]),
);

function effectiveConfig() {
  return {
    canonicalization: "jcs-v8-v1",
    currency: model.currency,
    featureFlags: [],
    roundingPolicy: "native-model",
  };
}

function writer(): RunStore {
  return {
    findByIdempotency: vi.fn(async () => null),
    probeActiveVersion: vi.fn(async () => active.version),
    record: vi.fn(async (row): Promise<StoredRun> => ({
      id: "30000000-0000-8000-8000-000000000001",
      modelId: row.modelId,
      modelVersion: row.expectedVersion,
      status: row.status,
      requestHash: row.requestHash,
      createdAt: "2026-08-20T00:01:00.000Z",
      result: row.result,
      provenanceStatus: row.provenanceStatus,
      replayResult: row.replayResult,
      replayDiff: row.replayDiff ?? [],
      replayUnavailableReason: row.replayUnavailableReason ?? null,
      errorCode: row.errorCode,
      safeErrorMessage: row.safeErrorMessage,
    })),
  };
}

async function savedBlthRun(version: string, result: ReturnType<typeof computeBlthDcf>): Promise<RunDetail> {
  const release = getRelease("blth-dcf", version)!;
  const defaultsApplied = { ...effectiveInput };
  const config = effectiveConfig();
  return {
    id: RUN_ID,
    userId: USER_ID,
    modelId: "blth-dcf",
    modelName: model.name,
    modelVersion: version,
    versionStatus: release.status,
    engineArtifactDigest: release.engineArtifactDigest,
    status: "succeeded",
    createdAt: "2026-08-01T00:00:00.000Z",
    completedAt: "2026-08-01T00:00:01.000Z",
    submittedInput: {},
    effectiveInput,
    defaultsApplied,
    effectiveConfig: config,
    result,
    resultDisplaySummary: result.outputs,
    inputSchemaVersion: release.inputSchemaVersion,
    outputSchemaVersion: release.outputSchemaVersion,
    hashes: {
      request: await canonicalDigest({ dataSnapshots: [], inputs: {}, modelId: "blth-dcf" }),
      input: await canonicalDigest(effectiveInput),
      output: await canonicalDigest(result),
      config: await canonicalDigest(config),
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
    skillId: null,
    runtimeKind: "model",
    parentRunId: null,
    context: null,
    versionTuple: null,
    checks: [],
    warnings: [],
    sourceReferences: [],
    workflowRevision: null,
  };
}

describe("release identity（Fix-1：不可变 1.0.0 + 新冻结 1.1.0）", () => {
  it("1.1.0 是 active 且 supersedes 1.0.0；1.0.0 retired 且 digest/changelog 保持首发原值", () => {
    expect(active.version).toBe("1.1.0");
    expect(active.supersedes).toBe("1.0.0");
    expect(frozen.status).toBe("retired");
    expect(frozen.engineArtifactDigest).toBe(
      "sha256:07c801aca7dab7f8b0fae8e8c68c93a029a6847b7bfc81a033a071731d189943",
    );
    expect(frozen.releasedAt).toBe("2026-07-12");
    expect(frozen.changelog).toBe(
      "Initial versioned release (PROVISIONAL value — pending owner B1). Excel-golden revenue engine (±5% vs v6.38.xlsx); DCF valuation outputs invariant-only.",
    );
  });

  it("版本解析按存储版本路由：1.1.0 → live，1.0.0 → frozen，未知 → unavailable（fail-closed）", () => {
    expect(resolveModule("blth-dcf", "1.1.0").status).toBe("live");
    expect(resolveModule("blth-dcf", "1.0.0").status).toBe("frozen");
    expect(resolveModule("blth-dcf", "9.9.9").status).toBe("unavailable");
  });
});

describe("黄金零漂移（默认基线精确值，BLR-Fix-G）", () => {
  const base = computeBlthDcf({ ...BLTH_DEFAULTS });

  it("默认 per_share / EV / 终值占比 与锚点逐位相等", () => {
    expect(base.outputs.per_share).toBe(BLTH_GOLDEN_PER_SHARE);
    expect(base.outputs.per_share).toBe(57.21155321538471);
    expect(base.outputs.ev).toBe(BLTH_GOLDEN_EV);
    expect(base.outputs.ev).toBe(229.56371477953886);
    expect(base.outputs.pv_terminal / base.outputs.ev).toBe(BLTH_GOLDEN_TERMINAL_SHARE);
    expect(base.outputs.pv_terminal / base.outputs.ev).toBe(0.937123712057671);
  });

  it("五适应症贡献 reconcile：末年收入之和 = peak_revenue，各占比和为 1", () => {
    expect(base.contributions).toHaveLength(5);
    const finalSum = base.contributions.reduce((a, c) => a + c.finalYearRevenue, 0);
    expect(finalSum).toBeCloseTo(base.outputs.peak_revenue, 9);
    const shareSum = base.contributions.reduce((a, c) => a + c.shareOfFinalYearInnovativeRevenue, 0);
    expect(Math.abs(shareSum - 1)).toBeLessThan(1e-9);
  });

  it("URL 与输入空间不漂移：路由 /models/blth-dcf、skill 身份、输入字段集不变", () => {
    const playground = getPlayground(BLTH_DCF_SKILL_ID)!;
    expect(playground.kind === "model" && playground.route).toBe("/models/blth-dcf");
    expect(new Set(model.inputs.map((f) => f.key))).toEqual(new Set(Object.keys(BLTH_DEFAULTS)));
  });
});

describe("1.0.0 legacy 结果形状投影", () => {
  const current = computeBlthDcf({ ...BLTH_DEFAULTS });
  const legacy = toLegacyBlth100Result(current);

  it("剥离全部 1.1.0 additive 审计字段；warnings 恢复 4 条静态基线", () => {
    expect(Object.keys(legacy).sort()).toEqual(
      ["cashflow", "cashflowSeries", "outputs", "sensitivity", "warnings", "waterfall"].sort(),
    );
    expect(legacy.warnings ?? []).toHaveLength(4);
    expect((legacy.warnings ?? []).every((w) => typeof w === "string")).toBe(true);
  });

  it("数值逐位不变（outputs / cashflow / sensitivity 与 1.1.0 相同引用语义）", () => {
    expect(legacy.outputs).toEqual(current.outputs);
    expect(legacy.cashflow).toEqual(current.cashflow);
    expect(legacy.sensitivity).toEqual(current.sensitivity);
  });
});

describe("replay 按存储版本路由（old & new release fixtures）", () => {
  it("旧 1.0.0 run：live 引擎计算 + legacy 投影 → identical（不是 drifted，更不是假 live）", async () => {
    // 预变更 1.0.0 run 的存储结果是 legacy 形状 + 其 outputHash。
    const legacyResult = toLegacyBlth100Result(computeBlthDcf({ ...BLTH_DEFAULTS }));
    const run = await savedBlthRun("1.0.0", legacyResult as ReturnType<typeof computeBlthDcf>);
    const store = writer();
    const out = await replayRun({
      original: run, userId: USER_ID, idempotencyKey: "replay:legacy100-001",
      correlationId: "corr-1", store,
    });
    expect(out.replayResult).toBe("identical");
    expect(out.modelVersion).toBe("1.0.0");
    const recorded = (store.record as ReturnType<typeof vi.fn>).mock.calls[0][0] as StoredRun & {
      replayResult: string;
    };
    expect(recorded.replayResult).toBe("identical");
  });

  it("新 1.1.0 run（含审计 envelope）：直接 live 计算 → identical", async () => {
    const run = await savedBlthRun("1.1.0", computeBlthDcf({ ...BLTH_DEFAULTS }));
    const out = await replayRun({
      original: run, userId: USER_ID, idempotencyKey: "replay:new110-0001",
      correlationId: "corr-2", store: writer(),
    });
    expect(out.replayResult).toBe("identical");
    expect(out.modelVersion).toBe("1.1.0");
  });

  it("若 1.0.0 结果形状投影缺失（additive 字段直算），比对必须暴露 drift —— 投影不可省略", async () => {
    // 反向 fixture：存的是 legacy 形状，但“不投影”的 1.1.0 结果与其不同。
    const legacyResult = toLegacyBlth100Result(computeBlthDcf({ ...BLTH_DEFAULTS }));
    expect(await canonicalDigest(computeBlthDcf({ ...BLTH_DEFAULTS }))).not.toBe(
      await canonicalDigest(legacyResult),
    );
  });

  it("未知版本的存储 run → fail-closed unavailable（不 fall-through 到当前代码）", async () => {
    const legacyResult = toLegacyBlth100Result(computeBlthDcf({ ...BLTH_DEFAULTS }));
    // 清单里不存在的版本：沿用 1.1.0 的 fixture，只改存储版本号。
    const run = {
      ...(await savedBlthRun("1.1.0", legacyResult as ReturnType<typeof computeBlthDcf>)),
      modelVersion: "9.9.9",
    };
    await expect(
      replayRun({
        original: run, userId: USER_ID, idempotencyKey: "replay:unknown-9999",
        correlationId: "corr-3", store: writer(),
      }),
    ).rejects.toMatchObject({ code: "ARTIFACT_UNAVAILABLE" });
  });

  it("IDOR：其他用户 replay 他人 run → RUN_NOT_FOUND（404，不泄漏存在性）", async () => {
    const run = await savedBlthRun("1.1.0", computeBlthDcf({ ...BLTH_DEFAULTS }));
    await expect(
      replayRun({
        original: run,
        userId: "40000000-0000-8000-8000-000000000002",
        idempotencyKey: "replay:idor-0001",
        correlationId: "corr-4",
        store: writer(),
      }),
    ).rejects.toMatchObject({ code: "RUN_NOT_FOUND", httpStatus: 404 });
  });

  it("HistoryError 类型守卫（imports 生效，避免只测 happy path）", () => {
    expect(new HistoryError("RUN_NOT_FOUND", 404, "x", false).name).toBe("HistoryError");
  });
});
