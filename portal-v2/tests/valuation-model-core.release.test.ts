/**
 * WP-23（0.10.0 发布）：双发布路径测试。
 *
 *  - 0.9.0 冻结重放：自包含快照管线对 0.9.0 形状的 effectiveInput（无 0.10.0
 *    新字段）逐位重算，黄金哈希 = 发布前实测（6939a272… / 0c568e53…）；
 *  - 版本路由：resolveModule 0.9.0 → frozen、0.10.0 → live、未知 → unavailable；
 *  - 0.10.0 digest 闭包与清单一致（含 frozen-0.9.0.ts）；
 *  - BLTH/legacy 模型不变：blth-dcf artifact digest、共享 replay 适配器行为、
 *    黄金数值保持；
 *  - replayRun：存储 0.9.0 的 durable run 重放 identical（旧实现路径）。
 */
import { describe, expect, it, vi } from "vitest";
import { canonicalDigest } from "@/lib/engine/digest";
import {
  VALUATION_MODEL_CORE_DEFAULTS,
  toCore090Result,
} from "@/lib/engine/models/valuation-model-core";
import { VALUATION_MODEL_CORE_DEFAULTS_090 } from "@/lib/engine/models/valuation-model-core/frozen-0.9.0";
import { getActiveRelease, getRelease, getFrozenResultAdapter, resolveModule } from "@/lib/engine/versions";
import { getModel } from "@/lib/engine/registry";
import { computeBlthDcf } from "@/lib/engine/models/blth-dcf/compute";
import { BLTH_DEFAULTS } from "@/lib/engine/models/blth-dcf/defaults";
import { toLegacyBlth100Result } from "@/lib/engine/models/blth-dcf/legacy-1.0.0";
import { replayRun, type RunDetail } from "@/lib/runs/history";
import { digestModel, digestShared } from "./support/engineDigest";

/** 0.9.0 发布前（d0ce623 基线）实测的审计结果黄金哈希。 */
const GOLDEN_HASH_090_ASSUMPTION = "sha256:6939a27249fc36a93141997200ab302317f9ca164db2060720e39d5a19a23502";
const GOLDEN_HASH_090_STATEMENT = "sha256:0c568e535420eafd69105d87983ba7d42534541b15a6baf83cd99a90acf40619";

const USER_ID = "10000000-0000-8000-8000-000000000001";

describe("0.9.0 冻结重放 — 黄金哈希（byte-for-byte）", () => {
  it("assumption 默认向量（0.9.0 形状输入）重算哈希与发布前实测一致", async () => {
    // 0.9.0 时代的 effectiveInput：无 openingPpe / statement 组件序列等新字段。
    const legacyInputs = { ...VALUATION_MODEL_CORE_DEFAULTS_090 };
    const replayed = toCore090Result(legacyInputs);
    expect(await canonicalDigest(replayed)).toBe(GOLDEN_HASH_090_ASSUMPTION);
    expect(replayed.outputs.perShare).toBe(24.891907);
    expect(replayed.outputs.enterpriseValue).toBe(2589.190665);
  });

  it("statement 向量（0.9.0 旧序列）重算哈希与发布前实测一致", async () => {
    const legacyInputs = {
      ...VALUATION_MODEL_CORE_DEFAULTS_090,
      mode: "statement",
      statementFcff: "120; 180; 240; 300; 360",
    };
    expect(await canonicalDigest(toCore090Result(legacyInputs))).toBe(GOLDEN_HASH_090_STATEMENT);
  });

  it("冻结适配器路由：0.9.0 适配器完全绕过 live 引擎（live compute 不被调用）", () => {
    const adapter = getFrozenResultAdapter("valuation-model-core", "0.9.0")!;
    expect(adapter).toBeDefined();
    const computeLive = vi.fn(() => {
      throw new Error("live engine must not be used for 0.9.0 replay");
    });
    const result = adapter({ ...VALUATION_MODEL_CORE_DEFAULTS_090 }, computeLive);
    expect(computeLive).not.toHaveBeenCalled();
    expect(result.outputs.perShare).toBe(24.891907);
  });
});

describe("版本路由（version-aware compute / durable replay）", () => {
  it("0.10.0（active）→ live；0.9.0（retired）→ frozen；未知 → unavailable（fail-closed）", () => {
    expect(resolveModule("valuation-model-core", "0.10.0").status).toBe("live");
    expect(resolveModule("valuation-model-core", "0.9.0").status).toBe("frozen");
    expect(resolveModule("valuation-model-core", "0.11.0").status).toBe("unavailable");
  });

  it("registry live 模型即 0.10.0（新运行走 0.10.0 实现）", () => {
    const model = getModel("valuation-model-core")!;
    expect(model.version).toBe("0.10.0");
    expect(model.inputSchemaVersion).toBe("1.1.0");
    expect(model.outputSchemaVersion).toBe("1.1.0");
    const r = model.compute({ ...VALUATION_MODEL_CORE_DEFAULTS }) as unknown as { schedules: unknown; sensitivity: unknown[] };
    expect(r.schedules).toBeDefined();
    expect(r.sensitivity.length).toBeGreaterThan(0);
  });

  it("0.10.0 release 行：digest 闭包（含 frozen-0.9.0.ts）与活文件重算一致；0.9.0 保留历史 digest", async () => {
    const active = getActiveRelease("valuation-model-core")!;
    expect(active.version).toBe("0.10.0");
    expect(await digestModel("valuation-model-core")).toBe(active.engineArtifactDigest);
    expect(await digestShared()).toBe(active.sharedEngineDigest);
    const retired = getRelease("valuation-model-core", "0.9.0")!;
    expect(retired.status).toBe("retired");
    expect(retired.engineArtifactDigest).toBe("sha256:aec892a2c5fb22b621e455d2578d5bd7f72be7b1a4175133db2589003256545b");
    expect(await digestModel("valuation-model-core")).not.toBe(retired.engineArtifactDigest);
  });
});

describe("BLTH / legacy 模型不受 0.10.0 发布影响", () => {
  it("blth-dcf artifact digest 与共享引擎摘要与清单一致（数值与发布身份不变）", async () => {
    const active = getActiveRelease("blth-dcf")!;
    expect(active.version).toBe("1.1.0");
    expect(await digestModel("blth-dcf")).toBe(active.engineArtifactDigest);
    expect(getRelease("blth-dcf", "1.0.0")!.engineArtifactDigest).toBe(
      "sha256:07c801aca7dab7f8b0fae8e8c68c93a029a6847b7bfc81a033a071731d189943",
    );
  });

  it("blth 黄金数值与 1.0.0 legacy 投影行为不变", () => {
    const current = computeBlthDcf({ ...BLTH_DEFAULTS });
    const legacy = toLegacyBlth100Result(current);
    expect(legacy.outputs.perShare).toBe(current.outputs.perShare);
    const blthAdapter = getFrozenResultAdapter("blth-dcf", "1.0.0")!;
    expect(blthAdapter({ ...BLTH_DEFAULTS }, (i) => computeBlthDcf(i)).outputs).toEqual(legacy.outputs);
    expect(resolveModule("blth-dcf", "1.0.0").status).toBe("frozen");
    expect(resolveModule("blth-dcf", "1.1.0").status).toBe("live");
  });
});

describe("replayRun — 0.9.0 旧 durable run 的版本感知重放", () => {
  it("存储 modelVersion=0.9.0 的 run：冻结实现重放 identical（旧结果哈希不变、不漂移）", async () => {
    const release090 = getRelease("valuation-model-core", "0.9.0")!;
    // 0.9.0 时代的 effectiveInput 与结果（黄金哈希锁定的那份）。
    const effectiveInput = { ...VALUATION_MODEL_CORE_DEFAULTS_090 };
    const result = toCore090Result(effectiveInput);
    const original: RunDetail = {
      id: "20000000-0000-8000-8000-000000000071",
      userId: USER_ID,
      modelId: "valuation-model-core",
      modelName: "通用估值核心 FCFF DCF",
      modelVersion: "0.9.0",
      versionStatus: "retired",
      engineArtifactDigest: release090.engineArtifactDigest,
      status: "succeeded",
      createdAt: "2026-08-20T00:00:00.000Z",
      completedAt: null,
      submittedInput: {},
      effectiveInput,
      defaultsApplied: { ...effectiveInput },
      effectiveConfig: {},
      result,
      resultDisplaySummary: result.outputs,
      inputSchemaVersion: release090.inputSchemaVersion,
      outputSchemaVersion: release090.outputSchemaVersion,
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
      idempotencyKey: "core090-replay-0001",
      correlationId: "corr-core090",
      store: {
        findByIdempotency: async () => null,
        probeActiveVersion: async () => "0.10.0",
        record: async (row) => ({
          id: "40000000-0000-8000-8000-000000000072",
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
    // 重放结果 = 0.9.0 形状（无 0.10.0 schedules/新输出键）。
    expect(Object.keys(replayed.result.outputs)).not.toContain("endingCash");
    expect((replayed.result as { schedules?: unknown }).schedules).toBeDefined(); // 0.9.0 审计层同样有派生日程
  });

  it("0.9.0 旧 statement run（无六序列新字段）：live 0.10.0 会拒绝的输入，冻结路径重放 identical", async () => {
    const effectiveInput = {
      ...VALUATION_MODEL_CORE_DEFAULTS_090,
      mode: "statement",
      statementFcff: "120; 180; 240; 300; 360",
    };
    const result = toCore090Result(effectiveInput);
    const replayed = await replayRun({
      original: {
        id: "20000000-0000-8000-8000-000000000073",
        userId: USER_ID,
        modelId: "valuation-model-core",
        modelName: "通用估值核心 FCFF DCF",
        modelVersion: "0.9.0",
        versionStatus: "retired",
        engineArtifactDigest: getRelease("valuation-model-core", "0.9.0")!.engineArtifactDigest,
        status: "succeeded",
        createdAt: "2026-08-20T00:00:00.000Z",
        completedAt: null,
        submittedInput: {},
        effectiveInput,
        defaultsApplied: { ...effectiveInput },
        effectiveConfig: {},
        result,
        resultDisplaySummary: null,
        inputSchemaVersion: "1.0.0",
        outputSchemaVersion: "1.0.0",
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
      },
      userId: USER_ID,
      idempotencyKey: "core090-replay-0002",
      correlationId: "corr-core090-b",
      store: {
        findByIdempotency: async () => null,
        probeActiveVersion: async () => "0.10.0",
        record: async (row) => ({
          id: "40000000-0000-8000-8000-000000000074",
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
  });
});
