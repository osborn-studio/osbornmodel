import { describe, expect, it, vi } from "vitest";
import { SupabaseRunStore } from "@/lib/runs/supabase-store";
import type { RecordRunInput } from "@/lib/runs/service";

const RUN_ROW = {
  id: "20000000-0000-4000-8000-000000000001",
  model_id: "income-hold",
  status: "succeeded",
  request_hash: "sha256:" + "a".repeat(64),
  created_at: "2026-08-02T00:00:00.000Z",
  result: { outputs: { levered_irr: 0.2 }, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] },
  provenance_status: "not_applicable",
  replay_result: "not_requested",
  replay_diff: [],
  replay_unavailable_reason: null,
  error_code: null,
  safe_error_message: null,
  model_versions: { version: "0.9.0" },
};

function fakeClient(options: { run?: typeof RUN_ROW | null; version?: string; error?: { code: string; message: string } } = {}) {
  const calls: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const rpc = vi.fn(async (_name: string, _params: Record<string, unknown>) => {
    void _name;
    void _params;
    return { data: RUN_ROW.id, error: options.error ?? null };
  });
  return {
    calls,
    rpc,
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => { filters.push([column, value]); return builder; },
        maybeSingle: async () => {
          calls.push({ table, filters: [...filters] });
          if (options.error) return { data: null, error: options.error };
          if (table === "model_versions") return { data: { version: options.version ?? "0.9.0" }, error: null };
          return { data: options.run === undefined ? RUN_ROW : options.run, error: null };
        },
      };
      return builder;
    },
  };
}

function recordInput(): RecordRunInput {
  return {
    userId: "10000000-0000-4000-8000-000000000001",
    modelId: "income-hold",
    expectedVersion: "0.9.0",
    idempotencyKey: "acceptance-run-0001",
    status: "succeeded",
    submittedInput: {}, effectiveInput: {}, defaultsApplied: {}, effectiveConfig: {},
    requestHash: "sha256:" + "a".repeat(64), inputHash: "sha256:" + "b".repeat(64),
    outputHash: "sha256:" + "c".repeat(64), configHash: "sha256:" + "d".repeat(64),
    snapshotSetHash: "sha256:" + "e".repeat(64), provenanceHash: "sha256:" + "f".repeat(64),
    executionManifestHash: "sha256:" + "1".repeat(64),
    result: RUN_ROW.result, resultDisplaySummary: { levered_irr: 0.2 },
    inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0",
    runtimeManifest: {}, replayOfRunId: null, replayResult: "not_requested",
    provenanceStatus: "not_applicable", errorCode: null, errorStage: null,
    safeErrorMessage: null, correlationId: "corr-store-1",
  };
}

describe("SupabaseRunStore", () => {
  it("finds a scoped idempotent run and maps its joined version", async () => {
    const client = fakeClient();
    const store = new SupabaseRunStore(client as never);
    const run = await store.findByIdempotency(
      "10000000-0000-4000-8000-000000000001", "income-hold", "acceptance-run-0001",
    );
    expect(run).toMatchObject({ id: RUN_ROW.id, modelId: "income-hold", modelVersion: "0.9.0" });
    expect(client.calls[0].filters).toEqual([
      ["user_id", "10000000-0000-4000-8000-000000000001"],
      ["model_id", "income-hold"],
      ["idempotency_key", "acceptance-run-0001"],
    ]);
  });

  it("returns null when no idempotency row exists", async () => {
    const store = new SupabaseRunStore(fakeClient({ run: null }) as never);
    await expect(store.findByIdempotency("u", "income-hold", "key-key-1")).resolves.toBeNull();
  });

  it("probes exactly the active production version", async () => {
    const client = fakeClient({ version: "0.9.0" });
    const store = new SupabaseRunStore(client as never);
    await expect(store.probeActiveVersion("income-hold")).resolves.toBe("0.9.0");
    expect(client.calls[0].filters).toEqual([
      ["model_id", "income-hold"], ["environment", "production"], ["status", "active"],
    ]);
  });

  it("passes the reviewed expected version into the atomic RPC then verifies the committed row", async () => {
    const client = fakeClient();
    const store = new SupabaseRunStore(client as never);
    const run = await store.record(recordInput());
    expect(client.rpc).toHaveBeenCalledWith("record_model_run", expect.objectContaining({
      p_user_id: "10000000-0000-4000-8000-000000000001",
      p_model_id: "income-hold",
      p_expected_version: "0.9.0",
      p_idempotency_key: "acceptance-run-0001",
      p_request_hash: "sha256:" + "a".repeat(64),
    }));
    expect(run.id).toBe(RUN_ROW.id);
    expect(client.calls.at(-1)?.filters).toEqual([["id", RUN_ROW.id]]);
  });

  it("uses the cloning replay RPC so callers cannot replace retained input/config evidence", async () => {
    const client = fakeClient();
    const store = new SupabaseRunStore(client as never);
    await store.record({
      ...recordInput(),
      replayOfRunId: "10000000-0000-4000-8000-000000000099",
      replayResult: "drifted",
      replayDiff: [{ path: "/outputs/irr", saved: 0.1, replayed: 0.2 }],
    });
    expect(client.rpc).toHaveBeenCalledWith("record_model_replay", expect.objectContaining({
      p_original_run_id: "10000000-0000-4000-8000-000000000099",
      p_expected_version: "0.9.0",
      p_replay_result: "drifted",
      p_replay_diff: [{ path: "/outputs/irr", saved: 0.1, replayed: 0.2 }],
    }));
    const parameters = client.rpc.mock.calls[0][1] as Record<string, unknown>;
    expect(parameters).not.toHaveProperty("p_effective_input");
    expect(parameters).not.toHaveProperty("p_effective_config");
    expect(parameters).not.toHaveProperty("p_input_hash");
  });

  it("redacts raw database messages while retaining SQLSTATE for typed conflict mapping", async () => {
    const client = fakeClient({ error: { code: "23505", message: "secret constraint detail" } });
    const store = new SupabaseRunStore(client as never);
    const error = await store.findByIdempotency("u", "income-hold", "key-key-1").catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "23505", message: "run store database operation failed" });
    expect(JSON.stringify(error)).not.toContain("secret constraint detail");
  });
});
