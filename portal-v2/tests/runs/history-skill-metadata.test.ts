// WP-13 integration-risk fix: user-authorized history detail / admin reads /
// replay must surface the WP-12 persisted skill audit metadata, stay
// IDOR-safe (owner filter / purpose-audited admin RPC), and map legacy
// pre-0010 rows to safe null/default values.

import { describe, expect, it, vi } from "vitest";
import { canonicalDigest } from "@/lib/engine/digest";
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";
import { SupabaseRunHistoryStore } from "@/lib/runs/history-store";
import { replayRun, type RunDetail } from "@/lib/runs/history";
import type { RunStore, StoredRun } from "@/lib/runs/service";

const USER_ID = "10000000-0000-4000-8000-000000000001";
const RUN_ID = "20000000-0000-4000-8000-000000000001";
const PARENT_RUN_ID = "20000000-0000-4000-8000-000000000042";

function detailRow(overrides: Record<string, unknown> = {}) {
  return {
    id: RUN_ID,
    user_id: USER_ID,
    model_id: "income-hold",
    model_version_id: "v-row-1",
    status: "succeeded",
    request_hash: "sha256:" + "1".repeat(64),
    input_hash: "sha256:" + "2".repeat(64),
    output_hash: "sha256:" + "3".repeat(64),
    config_hash: "sha256:" + "4".repeat(64),
    snapshot_set_hash: "sha256:" + "5".repeat(64),
    provenance_hash: "sha256:" + "6".repeat(64),
    execution_manifest_hash: "sha256:" + "7".repeat(64),
    replay_of_run_id: null,
    replay_result: "not_requested",
    replay_diff: null,
    replay_unavailable_reason: null,
    provenance_status: "not_applicable",
    runtime_manifest: {},
    submitted_input: {},
    effective_input: {},
    defaults_applied: {},
    input_schema_version: "1.0.0",
    result: { outputs: {}, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] },
    result_display_summary: null,
    output_schema_version: "1.0.0",
    effective_config: {},
    error_code: null,
    error_stage: null,
    safe_error_message: null,
    created_at: "2026-08-02T00:00:00.000Z",
    completed_at: "2026-08-02T00:00:01.000Z",
    model_versions: { ...VERSION_ROW },
    ...overrides,
  };
}

const VERSION_ROW = {
  id: "v-row-1", version: "0.9.0", status: "active",
  engine_artifact_digest: "sha256:" + "a".repeat(64),
};

function clientWith(row: Record<string, unknown> | null, admin = false) {
  const calls = {
    eqFilters: [] as Array<[string, unknown]>,
    rpc: null as { fn: string; params: Record<string, unknown> } | null,
  };
  const runBuilder = {
    select: () => runBuilder,
    eq: (column: string, value: unknown) => {
      calls.eqFilters.push([column, value]);
      return runBuilder;
    },
    maybeSingle: async () => ({ data: row, error: null }),
  };
  const versionBuilder = {
    select: () => versionBuilder,
    in: async () => ({ data: [VERSION_ROW], error: null }),
  };
  const client = {
    calls,
    from: (table: string) => (table === "model_runs" ? runBuilder : versionBuilder),
    rpc: admin
      ? async (fn: string, params: Record<string, unknown>) => {
          calls.rpc = { fn, params };
          return { data: row ? [row] : null, error: null };
        }
      : vi.fn(),
  };
  return client;
}

describe("history detail mapping returns persisted skill audit metadata (WP-13 risk fix)", () => {
  it("returns skill fields for an owner reading their own skill-tagged run", async () => {
    const client = clientWith(detailRow({
      skill_id: "equity.cxmt-double-band",
      runtime_kind: "model",
      parent_run_id: PARENT_RUN_ID,
      context: { entityId: "cxmt", currency: "CNY", valuationDate: "2026-08-20" },
      version_tuple: { skillVersion: "0.1.0", engineVersion: "0.0.0" },
      checks: [{ id: "source.cxmt_main_bs_balance", status: "fail", blocking: false }],
      warnings: [{ code: "TERMINAL_SHARE", message: "终值占比 94%" }],
      source_references: [{ id: "cxmt-v74", title: "长鑫 V7.4 工作簿" }],
    }));
    const store = new SupabaseRunHistoryStore(client as never);
    const detail = await store.getOwn(USER_ID, RUN_ID);
    expect(detail).toMatchObject({
      skillId: "equity.cxmt-double-band",
      runtimeKind: "model",
      parentRunId: PARENT_RUN_ID,
      context: { entityId: "cxmt", currency: "CNY" },
      versionTuple: { skillVersion: "0.1.0" },
    });
    expect(detail!.checks).toHaveLength(1);
    expect(detail!.warnings).toHaveLength(1);
    expect(detail!.sourceReferences).toHaveLength(1);
    // IDOR safety stays on the query boundary: owner filter is mandatory.
    expect(client.calls.eqFilters).toEqual([["id", RUN_ID], ["user_id", USER_ID]]);
  });

  it("maps workflow runs (Buffett) including workflowRevision", async () => {
    const client = clientWith(detailRow({
      skill_id: "investment.buffett-system-flow",
      runtime_kind: "workflow",
      workflow_revision: 3,
    }));
    const store = new SupabaseRunHistoryStore(client as never);
    const detail = await store.getOwn(USER_ID, RUN_ID);
    expect(detail).toMatchObject({
      skillId: "investment.buffett-system-flow",
      runtimeKind: "workflow",
      workflowRevision: 3,
    });
  });

  it("maps legacy pre-0010 rows to safe null/default values", async () => {
    const client = clientWith(detailRow());
    const store = new SupabaseRunHistoryStore(client as never);
    const detail = await store.getOwn(USER_ID, RUN_ID);
    expect(detail).toMatchObject({
      skillId: null,
      runtimeKind: "model",
      parentRunId: null,
      context: null,
      versionTuple: null,
      checks: [],
      warnings: [],
      sourceReferences: [],
      workflowRevision: null,
    });
  });

  it("admin reads only go through the purpose-audited RPC and still map skill fields", async () => {
    const client = clientWith(detailRow({
      skill_id: "equity.blth-dcf",
      user_id: "90000000-0000-4000-8000-000000000009",
    }), true);
    const store = new SupabaseRunHistoryStore(client as never);
    const detail = await store.getAdmin(USER_ID, RUN_ID, "reproducibility_audit", "corr-admin-1");
    expect(client.calls.rpc).toMatchObject({
      fn: "admin_read_run",
      params: {
        p_actor_user_id: USER_ID,
        p_run_id: RUN_ID,
        p_purpose_code: "reproducibility_audit",
        p_correlation_id: "corr-admin-1",
      },
    });
    expect(detail).toMatchObject({ skillId: "equity.blth-dcf", userId: "90000000-0000-4000-8000-000000000009" });
  });
});

describe("replay keeps working with skill-tagged runs (WP-13 risk fix)", () => {
  async function skillTaggedRun(): Promise<RunDetail> {
    const model = getModel("income-hold")!;
    const release = getActiveRelease(model.id)!;
    const effectiveInput = Object.fromEntries(model.inputs.map((field) => [field.key, field.default]));
    const result = model.compute(effectiveInput);
    const defaultsApplied = { ...effectiveInput };
    const effectiveConfig = {
      canonicalization: "jcs-v8-v1", currency: model.currency,
      featureFlags: [], roundingPolicy: "native-model",
    };
    return {
      id: RUN_ID, userId: USER_ID, modelId: model.id, modelName: model.name,
      modelVersion: model.version!, versionStatus: "active",
      engineArtifactDigest: release.engineArtifactDigest,
      status: "succeeded", createdAt: "2026-08-02T00:00:00.000Z",
      completedAt: "2026-08-02T00:00:01.000Z",
      submittedInput: {}, effectiveInput, defaultsApplied, effectiveConfig,
      result, resultDisplaySummary: result.outputs,
      inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0",
      hashes: {
        request: "sha256:" + "1".repeat(64),
        input: await canonicalDigest(effectiveInput),
        output: await canonicalDigest(result),
        config: await canonicalDigest(effectiveConfig),
        snapshots: await canonicalDigest([]),
        provenance: await canonicalDigest({ defaultsApplied, status: "not_applicable" }),
        executionManifest: "sha256:" + "b".repeat(64),
      },
      provenanceStatus: "not_applicable", missingProvenance: [],
      runtimeManifest: {
        engineArtifactDigest: release.engineArtifactDigest,
        sharedEngineDigest: release.sharedEngineDigest,
        releaseSourceCommitSha: release.sourceCommitSha,
        applicationCommitSha: release.sourceCommitSha,
        deploymentReference: "test", runtime: "edge-v8",
      },
      replayOfRunId: null, replayResult: "not_requested", replayDiff: [],
      replayUnavailableReason: null,
      errorCode: null, errorStage: null, safeErrorMessage: null,
      skillId: "equity.blth-dcf",
      runtimeKind: "model",
      parentRunId: PARENT_RUN_ID,
      context: { entityId: "blth", currency: "CNY" },
      versionTuple: { skillVersion: "0.1.0", engineVersion: "1.0.0" },
      checks: [{ id: "run.finite_outputs", status: "pass", blocking: true }],
      warnings: [{ code: "TERMINAL_SHARE", message: "终值占比 94%" }],
      sourceReferences: [{ id: "blth-v638", title: "百利天恒 综合估值模型 v6.38" }],
      workflowRevision: null,
    };
  }

  function writer(): RunStore {
    return {
      findByIdempotency: vi.fn(async () => null),
      probeActiveVersion: vi.fn(async () => "0.9.0"),
      record: vi.fn(async (row): Promise<StoredRun> => ({
        id: "30000000-0000-4000-8000-000000000001",
        modelId: row.modelId,
        modelVersion: row.expectedVersion,
        status: row.status,
        requestHash: row.requestHash,
        createdAt: "2026-08-02T00:01:00.000Z",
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

  it("replays a skill-tagged run identically; skill fields do not break hash verification", async () => {
    const store = writer();
    const out = await replayRun({
      original: await skillTaggedRun(),
      userId: USER_ID,
      idempotencyKey: "replay:skill-meta-0001",
      correlationId: "corr-skill-replay",
      store,
    });
    expect(out.replayResult).toBe("identical");
    // SQL-side clone (migration 0010) carries the skill columns from the
    // original row; the service-layer replay record must not overwrite them.
    const recorded = (store.record as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>;
    expect(recorded.skillId).toBeUndefined();
    expect(recorded.context).toBeUndefined();
  });

  it("still refuses cross-owner replay of a skill-tagged run (IDOR)", async () => {
    const store = writer();
    const original = await skillTaggedRun();
    await expect(replayRun({
      original, userId: "70000000-0000-4000-8000-000000000007",
      idempotencyKey: "replay:skill-meta-0002", correlationId: "corr-idor", store,
    })).rejects.toMatchObject({ code: "RUN_NOT_FOUND", httpStatus: 404 });
    expect(store.record).not.toHaveBeenCalled();
  });
});
