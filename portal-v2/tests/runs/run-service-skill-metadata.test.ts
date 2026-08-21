// WP-12 focused tests: skill metadata flows end-to-end through the run service
// into the store, old (metadata-free) behavior is unchanged, and stored rows map
// the new columns back for history/replay consumers.

import { describe, expect, it, vi } from "vitest";
import { SupabaseRunStore } from "@/lib/runs/supabase-store";
import { executeDurableRun, type RecordRunInput, type RunStore, type StoredRun } from "@/lib/runs/service";
import { getModel } from "@/lib/engine/registry";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const PARENT_RUN_ID = "20000000-0000-4000-8000-000000000042";

function stored(overrides: Partial<StoredRun> = {}): StoredRun {
  return {
    id: "20000000-0000-4000-8000-000000000001",
    modelId: "blth-dcf",
    modelVersion: "1.1.0",
    status: "succeeded",
    requestHash: "sha256:" + "a".repeat(64),
    createdAt: "2026-08-20T00:00:00.000Z",
    result: { outputs: { per_share: 57.21 }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] },
    provenanceStatus: "not_applicable",
    replayResult: "not_requested",
    replayDiff: [],
    replayUnavailableReason: null,
    errorCode: null,
    safeErrorMessage: null,
    ...overrides,
  };
}

describe("executeDurableRun forwards skill metadata (WP-12)", () => {
  function store() {
    return {
      findByIdempotency: vi.fn(async () => null),
      probeActiveVersion: vi.fn(async () => "1.1.0"),
      record: vi.fn(async (row: RecordRunInput) =>
        stored({ requestHash: row.requestHash, result: row.result, status: row.status })),
    } as unknown as RunStore & { record: ReturnType<typeof vi.fn> };
  }

  it("persists skillId/context/checks/warnings/sources/parentRunId on the run record", async () => {
    const s = store();
    await executeDurableRun({
      model: getModel("blth-dcf")!,
      rawInputs: {},
      userId: USER_ID,
      idempotencyKey: "skill-meta-0001",
      correlationId: "corr-1",
      store: s,
      skill: {
        skillId: "equity.blth-dcf",
        runtimeKind: "model",
        parentRunId: PARENT_RUN_ID,
        context: { valuationDate: "2026-08-20", entityId: "blth", currency: "CNY", unit: "CNY/share" },
        versionTuple: { skillVersion: "0.1.0", engineVersion: "1.0.0" },
        checks: [{ id: "run.finite_outputs", scope: "run", status: "pass", blocking: true }],
        warnings: [{ code: "TERMINAL_SHARE", message: "终值占比 94%" }],
        sourceReferences: [{ id: "blth-v638", title: "百利天恒 综合估值模型 v6.38" }],
      },
    });
    expect(s.record).toHaveBeenCalled();
    const recorded = s.record.mock.calls[0][0] as RecordRunInput;
    expect(recorded.skillId).toBe("equity.blth-dcf");
    expect(recorded.runtimeKind).toBe("model");
    expect(recorded.parentRunId).toBe(PARENT_RUN_ID);
    expect(recorded.context).toMatchObject({ entityId: "blth", currency: "CNY" });
    // Fix-2：请求级 stub checks/warnings 被“计算结果携带的审计 envelope”派生值取代——
    // 持久化的必须是本 run 实际审计输出（WP-28 audit 层），而非调用方预填样例。
    expect((recorded.checks as { id: string }[]).map((c) => c.id)).toContain("run.wacc_gt_g");
    expect(recorded.checks).toHaveLength((recorded.result as unknown as { checks: unknown[] }).checks.length);
    expect((recorded.warnings as { code: string }[]).map((w) => w.code)).toContain("TERMINAL_VALUE_CONCENTRATION");
    expect((recorded.sourceReferences as { id: string }[]).map((x) => x.id)).toContain("blth-v6.38-xlsx");
    expect(recorded.versionTuple).toMatchObject({
      skillVersion: "0.1.0",
      engineVersion: "1.1.0",
      releaseDigest: "sha256:b7bc1b205a3444c21e3f08ff106158608b63d4409970af39628d8cafd7621b80",
    });
  });

  it("leaves record payloads untouched when no skill metadata is supplied (legacy compatibility)", async () => {
    const s = store();
    await executeDurableRun({
      model: getModel("blth-dcf")!,
      rawInputs: {},
      userId: USER_ID,
      idempotencyKey: "legacy-run-0001",
      correlationId: "corr-2",
      store: s,
    });
    const recorded = s.record.mock.calls[0][0] as RecordRunInput;
    expect(recorded.skillId).toBeUndefined();
    expect(recorded.parentRunId).toBeUndefined();
    // 黄金输出不受影响：compute 结果原样入存储。
    expect(recorded.result!.outputs.per_share).toBeCloseTo(57.21, 1);
  });

  it("also records skill metadata on the failed-run path (blocked/failed runs keep provenance)", async () => {
    const s = store();
    const failing = getModel("blth-dcf")!;
    await executeDurableRun({
      model: { ...failing, compute: () => { throw new Error("boom"); } },
      rawInputs: {},
      userId: USER_ID,
      idempotencyKey: "skill-meta-0002",
      correlationId: "corr-3",
      store: s,
      skill: { skillId: "equity.blth-dcf" },
    }).catch(() => undefined);
    const recorded = s.record.mock.calls[0][0] as RecordRunInput;
    expect(recorded.status).toBe("failed");
    expect(recorded.skillId).toBe("equity.blth-dcf");
  });
});

describe("SupabaseRunStore maps the new columns (read-back for history/replay)", () => {
  const RUN_ROW = {
    id: "20000000-0000-4000-8000-000000000001",
    model_id: "blth-dcf",
    status: "succeeded",
    request_hash: "sha256:" + "a".repeat(64),
    created_at: "2026-08-20T00:00:00.000Z",
    result: stored().result,
    provenance_status: "not_applicable",
    replay_result: "not_requested",
    replay_diff: [],
    replay_unavailable_reason: null,
    error_code: null,
    safe_error_message: null,
    model_versions: { version: "1.0.0" },
  };

  function client(row: Record<string, unknown>) {
    return {
      rpc: vi.fn(async () => ({ data: row.id, error: null })),
      from: () => {
        const builder = {
          select: () => builder,
          eq: () => builder,
          maybeSingle: async () => ({ data: row, error: null }),
        };
        return builder;
      },
    };
  }

  it("reads skill-tagged rows back with the new fields", async () => {
    const store = new SupabaseRunStore(client({
      ...RUN_ROW,
      runtime_kind: "model",
      skill_id: "equity.blth-dcf",
      parent_run_id: PARENT_RUN_ID,
      context: { entityId: "blth" },
      version_tuple: { engineVersion: "1.0.0" },
      checks: [{ id: "run.finite_outputs" }],
      warnings: [{ code: "TERMINAL_SHARE", message: "..." }],
      source_references: [{ id: "blth-v638" }],
      workflow_revision: null,
    }) as never);
    const run = await store.findByIdempotency(USER_ID, "blth-dcf", "k");
    expect(run?.skillId).toBe("equity.blth-dcf");
    expect(run?.parentRunId).toBe(PARENT_RUN_ID);
    expect(run?.runtimeKind).toBe("model");
    expect(run?.context).toEqual({ entityId: "blth" });
    expect(run?.checks).toHaveLength(1);
    expect(run?.warnings).toHaveLength(1);
    expect(run?.sourceReferences).toHaveLength(1);
  });

  it("reads pre-0010 (column-less) rows back with safe defaults", async () => {
    const store = new SupabaseRunStore(client({ ...RUN_ROW }) as never);
    const run = await store.findByIdempotency(USER_ID, "blth-dcf", "k");
    expect(run?.skillId).toBeNull();
    expect(run?.runtimeKind).toBe("model");
    expect(run?.checks).toEqual([]);
    expect(run?.warnings).toEqual([]);
    expect(run?.sourceReferences).toEqual([]);
    expect(run?.workflowRevision).toBeNull();
  });
});
