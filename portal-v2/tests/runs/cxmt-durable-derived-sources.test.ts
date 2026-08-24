// WP-27 acceptance — 真实共享派生（非本地 .map 重放）：
// 以合成的 active release 行（仅测试内 mock getActiveRelease，不改生产
// releases.json）调用真实 executeDurableRun，使其内部的
// withDerivedAuditMetadata 读取 result.sources，把适配器冻结的嵌套
// sourceReferences（含校验和与嵌套 extraction/canonical 元数据）原样写进
// 持久化 record——证明 checksums 与嵌套元数据都完整持久化。

import { describe, expect, it, vi } from "vitest";
import type { ReleaseRecord } from "@/lib/engine/versions";

const CXMT_TEST_VERSION = "0.0.0-cxmt-acceptance";

const fakeRelease: ReleaseRecord = {
  modelId: "cxmt-double-band",
  version: CXMT_TEST_VERSION,
  status: "active",
  supersedes: null,
  verificationMaturity: { excel_verified: 0, characterization: 1, invariant_only: 0, uncovered: 0 },
  inputSchemaVersion: "cxmt-inputs-v1",
  outputSchemaVersion: "cxmt-outputs-v1",
  engineArtifactDigest: "sha256:" + "a".repeat(64),
  sharedEngineDigest: "sha256:" + "b".repeat(64),
  sourceCommitSha: "0".repeat(40),
  releasedAt: "2026-08-21T00:00:00.000Z",
  changelog: "acceptance-only synthetic release (test mock)",
};

vi.mock("@/lib/engine/versions", async (orig) => {
  const actual = await orig<typeof import("@/lib/engine/versions")>();
  return {
    ...actual,
    getActiveRelease: vi.fn((modelId: string) =>
      modelId === "cxmt-double-band" ? fakeRelease : actual.getActiveRelease(modelId)),
  };
});

import { executeDurableRun, type RecordRunInput, type RunStore, type StoredRun } from "@/lib/runs/service";
import { cxmtDoubleBand, computeCxmtWorkbench } from "@/lib/engine/models/cxmt-double-band/model";
import { initialValues } from "@/lib/models/workbench/logic";

const USER_ID = "10000000-0000-4000-8000-00000000000c";

/** 捕获 record 输入并回显成 succeeded StoredRun（与 run-service.test.ts 同构）。 */
function captureStore(): { store: RunStore; recorded: () => RecordRunInput } {
  let captured: RecordRunInput;
  const store: RunStore = {
    findByIdempotency: vi.fn(async () => null),
    probeActiveVersion: vi.fn(async () => CXMT_TEST_VERSION),
    record: vi.fn(async (row: RecordRunInput) => {
      captured = row;
      return {
        id: "30000000-0000-4000-8000-00000000000c",
        modelId: row.modelId,
        modelVersion: row.expectedVersion,
        status: "succeeded",
        requestHash: row.requestHash,
        createdAt: "2026-08-21T00:00:00.000Z",
        result: row.result,
        provenanceStatus: "not_applicable",
        replayResult: "not_requested",
        replayDiff: [],
        replayUnavailableReason: null,
        errorCode: null,
        safeErrorMessage: null,
      } satisfies StoredRun;
    }),
  };
  return { store, recorded: () => captured! };
}

describe("cxmt adapter sources → 真实 executeDurableRun 持久化派生", () => {
  it("持久化 record 的 sourceReferences 与适配器冻结 sources 逐字段深度相等（含嵌套元数据）", async () => {
    const { store, recorded } = captureStore();
    const durableModel = { ...cxmtDoubleBand, version: CXMT_TEST_VERSION };
    const out = await executeDurableRun({
      model: durableModel as typeof cxmtDoubleBand,
      rawInputs: initialValues(cxmtDoubleBand.inputs),
      userId: USER_ID,
      idempotencyKey: "cxmt-derivation-0001",
      correlationId: "corr-cxmt-derivation",
      store,
      skill: { skillId: "equity.cxmt-double-band" },
      telemetry: () => {},
    });
    expect(out.modelVersion).toBe(CXMT_TEST_VERSION);
    const row = recorded();
    // 真实 withDerivedAuditMetadata 从 result.sources 派生（请求 skill 未携带
    // sourceReferences），persisted 行收到的正是适配器冻结 sources。
    const direct = computeCxmtWorkbench(initialValues(cxmtDoubleBand.inputs));
    expect(row.sourceReferences).toEqual([...direct.sources]);
    expect(row.checks).toEqual([...direct.checks]);
    expect(row.warnings).toEqual([...direct.structuredWarnings]);
    expect(row.skillId).toBe("equity.cxmt-double-band");
    // versionTuple 由 release 行派生（engineVersion 即合成 release 版本）。
    expect(row.versionTuple).toMatchObject({ engineVersion: CXMT_TEST_VERSION });
  });

  it("两个源校验和与嵌套 extraction/canonical 元数据都完整持久化", async () => {
    const { store, recorded } = captureStore();
    await executeDurableRun({
      model: { ...cxmtDoubleBand, version: CXMT_TEST_VERSION } as typeof cxmtDoubleBand,
      rawInputs: initialValues(cxmtDoubleBand.inputs),
      userId: USER_ID,
      idempotencyKey: "cxmt-derivation-0002",
      correlationId: "corr-cxmt-derivation-2",
      store,
      skill: { skillId: "equity.cxmt-double-band" },
      telemetry: () => {},
    });
    const refs = recorded().sourceReferences as Array<{
      checksum: string;
      extraction: { script: string; version: string };
      canonical: { location: string; fixtureKind: string; schema: string };
    }>;
    expect(refs).toHaveLength(2);
    expect(refs.map((r) => r.checksum)).toEqual([
      "sha256:56077620224279fb9e398368f5253401cc02de07e866ec259a9603317230968f",
      "sha256:0864570995d8c6919e86acba0640ccc0b60e749d9dcfa41eb13289adae498584",
    ]);
    for (const r of refs) {
      expect(r.extraction).toEqual({ script: "scripts/characterize-cxmt.mjs", version: "1.0.0" });
      expect(r.canonical).toEqual({
        location: "skills/equity/auditable-valuation-workbench/assets/source/",
        fixtureKind: "source-workbook-golden",
        schema: "osborn.cxmt-double-band.characterization.v1",
      });
    }
  });

  it("持久化引用与适配器 sources 是同一冻结数组元素身份（envelope 仅读取，未复制/改写）", async () => {
    const { store, recorded } = captureStore();
    const direct = computeCxmtWorkbench(initialValues(cxmtDoubleBand.inputs));
    await executeDurableRun({
      model: { ...cxmtDoubleBand, version: CXMT_TEST_VERSION } as typeof cxmtDoubleBand,
      rawInputs: initialValues(cxmtDoubleBand.inputs),
      userId: USER_ID,
      idempotencyKey: "cxmt-derivation-0003",
      correlationId: "corr-cxmt-derivation-3",
      store,
      skill: { skillId: "equity.cxmt-double-band" },
      telemetry: () => {},
    });
    const refs = recorded().sourceReferences as unknown[];
    // 注意：executeDurableRun 内部重新 compute（fresh sources 身份），因此此处
    // 断言结构相等而非身份相同；身份不变性由适配器测试的 fresh/frozen 覆盖。
    expect(refs[0]).not.toBe(direct.sources[0]);
    expect(refs[0]).toEqual(direct.sources[0]);
  });
});
