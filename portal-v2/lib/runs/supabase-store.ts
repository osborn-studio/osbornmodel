import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RecordRunInput, RunStore, StoredRun } from "./service";

interface RunRow {
  id: string;
  model_id: string;
  status: "succeeded" | "failed";
  request_hash: string;
  created_at: string;
  result: StoredRun["result"];
  provenance_status: StoredRun["provenanceStatus"];
  replay_result: StoredRun["replayResult"];
  replay_diff: StoredRun["replayDiff"] | null;
  replay_unavailable_reason: string | null;
  error_code: string | null;
  safe_error_message: string | null;
  model_versions: { version: string } | { version: string }[];
}

function versionOf(row: RunRow): string {
  const joined = row.model_versions;
  const version = Array.isArray(joined) ? joined[0]?.version : joined.version;
  if (!version) throw new Error("run store row is missing model version");
  return version;
}

function toStored(row: RunRow): StoredRun {
  return {
    id: row.id,
    modelId: row.model_id,
    modelVersion: versionOf(row),
    status: row.status,
    requestHash: row.request_hash,
    createdAt: row.created_at,
    result: row.result,
    provenanceStatus: row.provenance_status,
    replayResult: row.replay_result,
    replayDiff: row.replay_diff ?? [],
    replayUnavailableReason: row.replay_unavailable_reason,
    errorCode: row.error_code,
    safeErrorMessage: row.safe_error_message,
  };
}

function databaseError(error: { code?: string; message?: string } | null): Error & { code?: string } {
  const wrapped = new Error("run store database operation failed") as Error & { code?: string };
  wrapped.code = error?.code;
  return wrapped;
}

const RUN_SELECT = "id,model_id,status,request_hash,created_at,result,provenance_status,replay_result,replay_diff,replay_unavailable_reason,error_code,safe_error_message,model_versions!inner(version)";

export class SupabaseRunStore implements RunStore {
  constructor(private readonly client: SupabaseClient) {}

  async findByIdempotency(userId: string, modelId: string, idempotencyKey: string): Promise<StoredRun | null> {
    const { data, error } = await this.client
      .from("model_runs")
      .select(RUN_SELECT)
      .eq("user_id", userId)
      .eq("model_id", modelId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (error) throw databaseError(error);
    return data ? toStored(data as unknown as RunRow) : null;
  }

  async probeActiveVersion(modelId: string): Promise<string> {
    const { data, error } = await this.client
      .from("model_versions")
      .select("version")
      .eq("model_id", modelId)
      .eq("environment", "production")
      .eq("status", "active")
      .maybeSingle();
    if (error || !data?.version) throw databaseError(error);
    return data.version as string;
  }

  async record(input: RecordRunInput): Promise<StoredRun> {
    const replay = input.replayOfRunId !== null;
    const operation = replay ? "record_model_replay" : "record_model_run";
    const parameters = replay ? {
      p_user_id: input.userId,
      p_original_run_id: input.replayOfRunId,
      p_expected_version: input.expectedVersion,
      p_idempotency_key: input.idempotencyKey,
      p_status: input.status,
      p_request_hash: input.requestHash,
      p_output_hash: input.outputHash,
      p_execution_manifest_hash: input.executionManifestHash,
      p_result: input.result,
      p_result_display_summary: input.resultDisplaySummary,
      p_runtime_manifest: input.runtimeManifest,
      p_replay_result: input.replayResult,
      p_replay_diff: input.replayDiff ?? [],
      p_replay_unavailable_reason: input.replayUnavailableReason ?? null,
      p_error_code: input.errorCode,
      p_error_stage: input.errorStage,
      p_safe_error_message: input.safeErrorMessage,
      p_correlation_id: input.correlationId,
    } : {
      p_user_id: input.userId,
      p_model_id: input.modelId,
      p_expected_version: input.expectedVersion,
      p_idempotency_key: input.idempotencyKey,
      p_status: input.status,
      p_submitted_input: input.submittedInput,
      p_effective_input: input.effectiveInput,
      p_defaults_applied: input.defaultsApplied,
      p_effective_config: input.effectiveConfig,
      p_request_hash: input.requestHash,
      p_input_hash: input.inputHash,
      p_output_hash: input.outputHash,
      p_config_hash: input.configHash,
      p_snapshot_set_hash: input.snapshotSetHash,
      p_provenance_hash: input.provenanceHash,
      p_execution_manifest_hash: input.executionManifestHash,
      p_result: input.result,
      p_result_display_summary: input.resultDisplaySummary,
      p_input_schema_version: input.inputSchemaVersion,
      p_output_schema_version: input.outputSchemaVersion,
      p_runtime_manifest: input.runtimeManifest,
      p_replay_of_run_id: input.replayOfRunId,
      p_replay_result: input.replayResult,
      p_provenance_status: input.provenanceStatus,
      p_error_code: input.errorCode,
      p_error_stage: input.errorStage,
      p_safe_error_message: input.safeErrorMessage,
      p_correlation_id: input.correlationId,
    };
    const { data: runId, error } = await this.client.rpc(operation, parameters);
    if (error || typeof runId !== "string") throw databaseError(error);

    const { data: row, error: readError } = await this.client
      .from("model_runs")
      .select(RUN_SELECT)
      .eq("id", runId)
      .maybeSingle();
    if (readError || !row) throw databaseError(readError);
    return toStored(row as unknown as RunRow);
  }
}
