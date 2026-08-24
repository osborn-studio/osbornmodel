// WP-2E：Supabase 映射层 handoff 派生列投影（migration 0016 列），
// 旧 null 行不破坏映射。

import { describe, expect, it, vi } from "vitest";
import { SupabaseRunStore } from "@/lib/runs/supabase-store";

const BASE_ROW = {
  id: "20000000-0000-4000-8000-000000000001",
  model_id: "income-hold",
  status: "succeeded" as const,
  request_hash: "sha256:" + "a".repeat(64),
  created_at: "2026-08-02T00:00:00.000Z",
  result: { outputs: {}, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] },
  provenance_status: "not_applicable",
  replay_result: "not_requested",
  replay_diff: [],
  replay_unavailable_reason: null,
  error_code: null,
  safe_error_message: null,
  model_versions: { version: "0.9.0" },
};

function fakeClient(run: Record<string, unknown>) {
  return {
    rpc: vi.fn(async () => ({ data: BASE_ROW.id, error: null })),
    from(table: string) {
      if (table === "model_versions") {
        return {
          select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { version: "0.9.0" }, error: null }) }) }) }),
        };
      }
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => ({ data: run, error: null }),
      };
      return builder;
    },
  };
}

describe("SupabaseRunStore — WP-2E handoff 列映射", () => {
  it("handoff 链接行：parentWorkflowRunId / workflowChildRunId 投影为 camelCase", async () => {
    const store = new SupabaseRunStore(fakeClient({
      ...BASE_ROW,
      parent_workflow_run_id: "30000000-0000-4000-8000-00000000000a",
      workflow_child_run_id: "30000000-0000-4000-8000-00000000000b",
    }) as never);
    const run = await store.findByIdempotency("u", "income-hold", "k");
    expect(run).toMatchObject({
      parentWorkflowRunId: "30000000-0000-4000-8000-00000000000a",
      workflowChildRunId: "30000000-0000-4000-8000-00000000000b",
    });
  });

  it("legacy null 行（pre-0016）：两列安全回退 null，其余映射不变", async () => {
    const store = new SupabaseRunStore(fakeClient({ ...BASE_ROW }) as never);
    const run = await store.findByIdempotency("u", "income-hold", "k");
    expect(run).toMatchObject({
      id: BASE_ROW.id,
      parentWorkflowRunId: null,
      workflowChildRunId: null,
      skillId: null,
      runtimeKind: "model",
    });
  });

  it("record() 读回同样投影 handoff 列", async () => {
    const client = fakeClient({
      ...BASE_ROW,
      parent_workflow_run_id: "30000000-0000-4000-8000-00000000000a",
      workflow_child_run_id: "30000000-0000-4000-8000-00000000000b",
    });
    const store = new SupabaseRunStore(client as never);
    const run = await store.record({
      userId: "u1", modelId: "income-hold", expectedVersion: "0.9.0",
      idempotencyKey: "k", status: "succeeded",
      submittedInput: {}, effectiveInput: {}, defaultsApplied: {}, effectiveConfig: {},
      requestHash: "sha256:" + "a".repeat(64), inputHash: "sha256:" + "b".repeat(64),
      outputHash: null, configHash: "sha256:" + "d".repeat(64),
      snapshotSetHash: "sha256:" + "e".repeat(64), provenanceHash: "sha256:" + "f".repeat(64),
      executionManifestHash: "sha256:" + "1".repeat(64),
      result: null, resultDisplaySummary: null,
      inputSchemaVersion: "1.0.0", outputSchemaVersion: null,
      runtimeManifest: {}, replayOfRunId: null, replayResult: "not_requested",
      provenanceStatus: "not_applicable", errorCode: null, errorStage: null,
      safeErrorMessage: null, correlationId: "c1",
    });
    expect(run.parentWorkflowRunId).toBe("30000000-0000-4000-8000-00000000000a");
    expect(run.workflowChildRunId).toBe("30000000-0000-4000-8000-00000000000b");
  });
});
