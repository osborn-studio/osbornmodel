// WP-12 contract test (prior review requirement): the parameters the production
// SupabaseRunStore actually sends must match the SQL signature of the RPC the
// migration installs — especially p_expected_version, which production still
// sends against the 0008-installed record_model_run.

import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SupabaseRunStore } from "@/lib/runs/supabase-store";
import type { RecordRunInput } from "@/lib/runs/service";

const M10 = readFileSync(
  resolve(__dirname, "../../supabase/migrations/0010_model_run_skill_context.sql"), "utf8",
);
const M9 = readFileSync(
  resolve(__dirname, "../../supabase/migrations/0009_model_run_history_replay.sql"), "utf8",
);

function sqlParams(sql: string, fn: string): string[] {
  const match = sql.match(
    new RegExp(`create\\s+or\\s+replace\\s+function\\s+(?:public\\.)?${fn}\\s*\\(([\\s\\S]*?)\\)\\s*returns`, "i"),
  );
  if (!match) throw new Error(`function ${fn} not found in SQL`);
  return Array.from(match[1].matchAll(/\bp_(\w+)/g)).map((m) => `p_${m[1]}`);
}

const RUN_ROW = {
  id: "20000000-0000-4000-8000-000000000001",
  model_id: "blth-dcf",
  status: "succeeded",
  request_hash: "sha256:" + "a".repeat(64),
  created_at: "2026-08-20T00:00:00.000Z",
  result: { outputs: {}, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] },
  provenance_status: "not_applicable",
  replay_result: "not_requested",
  replay_diff: [],
  replay_unavailable_reason: null,
  error_code: null,
  safe_error_message: null,
  model_versions: { version: "1.0.0" },
};

function fakeClient() {
  return {
    rpc: vi.fn(async () => ({ data: RUN_ROW.id, error: null })),
    from: () => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => ({ data: RUN_ROW, error: null }),
      };
      return builder;
    },
  };
}

function recordInput(overrides: Partial<RecordRunInput> = {}): RecordRunInput {
  return {
    userId: "10000000-0000-4000-8000-000000000001",
    modelId: "blth-dcf",
    expectedVersion: "1.0.0",
    idempotencyKey: "contract-run-0001",
    status: "succeeded",
    submittedInput: {}, effectiveInput: {}, defaultsApplied: {}, effectiveConfig: {},
    requestHash: "sha256:" + "a".repeat(64), inputHash: "sha256:" + "b".repeat(64),
    outputHash: "sha256:" + "c".repeat(64), configHash: "sha256:" + "d".repeat(64),
    snapshotSetHash: "sha256:" + "e".repeat(64), provenanceHash: "sha256:" + "f".repeat(64),
    executionManifestHash: "sha256:" + "1".repeat(64),
    result: RUN_ROW.result, resultDisplaySummary: {},
    inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0",
    runtimeManifest: {}, replayOfRunId: null, replayResult: "not_requested",
    provenanceStatus: "not_applicable", errorCode: null, errorStage: null,
    safeErrorMessage: null, correlationId: "corr-1",
    ...overrides,
  };
}

describe("store ↔ migration RPC signature contract", () => {
  it("record_model_run: store sends exactly the 0010 signature, including p_expected_version", async () => {
    const client = fakeClient();
    const store = new SupabaseRunStore(client as never);
    await store.record(recordInput({
      skillId: "equity.blth-dcf",
      runtimeKind: "model",
      parentRunId: null,
      context: { entityId: "blth", currency: "CNY" },
      versionTuple: { engineVersion: "1.0.0" },
      checks: [{ id: "run.finite_outputs", status: "pass" }],
      warnings: [],
      sourceReferences: [],
      workflowRevision: null,
    }));

    const [name, params] = client.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(name).toBe("record_model_run");
    expect(Object.keys(params).sort()).toEqual(sqlParams(M10, "record_model_run").sort());
    expect(params).toHaveProperty("p_expected_version", "1.0.0");
  });

  it("record_model_replay: store sends exactly the (unchanged 0009) signature", async () => {
    const client = fakeClient();
    const store = new SupabaseRunStore(client as never);
    await store.record(recordInput({
      replayOfRunId: "20000000-0000-4000-8000-000000000099",
      replayResult: "identical",
    }));

    const [name, params] = client.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(name).toBe("record_model_replay");
    expect(Object.keys(params).sort()).toEqual(sqlParams(M9, "record_model_replay").sort());
    // Replay RPC never grew skill params: SQL-side it clones them from the original.
    expect(Object.keys(params)).not.toContain("p_skill_id");
    expect(sqlParams(M10, "record_model_replay")).toEqual(sqlParams(M9, "record_model_replay"));
  });

  it("omitting skill metadata still sends a signature-compatible payload (legacy callers)", async () => {
    const client = fakeClient();
    const store = new SupabaseRunStore(client as never);
    await store.record(recordInput());
    const [, params] = client.rpc.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(Object.keys(params).sort()).toEqual(sqlParams(M10, "record_model_run").sort());
    expect(params.p_skill_id).toBeNull();
    expect(params.p_runtime_kind).toBe("model");
    expect(params.p_checks).toEqual([]);
  });
});
