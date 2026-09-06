import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getModel } from "@/lib/engine/registry";
import { financeLabModel } from './finance-lab-routing';
import type { ComputeResult, Inputs } from "@/lib/engine/types";
import type { ProvenanceStatus, ReplayDiffEntry } from "./service";
import type { RunDetail, RunListItem } from "./history";

export interface RunCursor {
  createdAt: string;
  id: string;
}

export interface RunHistoryQuery {
  modelId: string | null;
  from: string | null;
  to: string | null;
  cursor: RunCursor | null;
  limit: number;
}

interface VersionRow {
  id: string;
  version: string;
  status: RunDetail["versionStatus"];
  engine_artifact_digest: string;
}

interface RunRow {
  id: string;
  user_id: string;
  model_id: string;
  model_version_id: string;
  status: "succeeded" | "failed";
  request_hash: string;
  input_hash: string;
  output_hash: string | null;
  config_hash: string;
  snapshot_set_hash: string;
  provenance_hash: string;
  execution_manifest_hash: string;
  replay_of_run_id: string | null;
  replay_result: RunDetail["replayResult"];
  replay_diff: ReplayDiffEntry[] | null;
  replay_unavailable_reason: string | null;
  provenance_status: ProvenanceStatus;
  runtime_manifest: Record<string, unknown>;
  submitted_input: Inputs;
  effective_input: Inputs;
  defaults_applied: Inputs;
  input_schema_version: string;
  result: ComputeResult | null;
  result_display_summary: Record<string, number> | null;
  output_schema_version: string | null;
  effective_config: Record<string, unknown>;
  error_code: string | null;
  error_stage: string | null;
  safe_error_message: string | null;
  created_at: string;
  completed_at: string | null;
  // migration 0010（WP-12）skill 审计列；`select *` 已带回，此处显式声明以便映射。
  runtime_kind?: "model" | "workflow";
  skill_id?: string | null;
  parent_run_id?: string | null;
  context?: Record<string, unknown> | null;
  version_tuple?: Record<string, unknown> | null;
  checks?: unknown[];
  warnings?: unknown[];
  source_references?: unknown[];
  workflow_revision?: number | null;
  // migration 0016（WP-2E）Buffett 工作流 handoff 派生列；`select *` 已带回。
  parent_workflow_run_id?: string | null;
  workflow_child_run_id?: string | null;
  model_versions?: VersionRow | VersionRow[];
}

const VERSION_SELECT = "id,version,status,engine_artifact_digest";
const DETAIL_SELECT = `*,model_versions!inner(${VERSION_SELECT})`;

function dbError(): Error {
  return new Error("run history database operation failed");
}

function joinedVersion(row: RunRow): VersionRow | null {
  const joined = row.model_versions;
  return (Array.isArray(joined) ? joined[0] : joined) ?? null;
}

function missingProvenance(row: RunRow): string[] {
  if (row.provenance_status === "not_applicable") return [];
  const missing: string[] = [];
  if (!row.input_hash) missing.push("input");
  if (!row.config_hash) missing.push("config");
  if (!row.snapshot_set_hash) missing.push("snapshots");
  if (!row.provenance_hash) missing.push("provenance");
  return missing;
}

function toDetail(row: RunRow, versionOverride?: VersionRow): RunDetail {
  const version = versionOverride ?? joinedVersion(row);
  if (!version) throw dbError();
  const model = getModel(row.model_id);
  return {
    id: row.id,
    userId: row.user_id,
    modelId: row.model_id,
    modelName: model?.name ?? financeLabModel(row.model_id)?.name ?? row.model_id,
    modelVersion: version.version,
    versionStatus: version.status,
    engineArtifactDigest: version.engine_artifact_digest,
    status: row.status,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    submittedInput: row.submitted_input ?? {},
    effectiveInput: row.effective_input ?? {},
    defaultsApplied: row.defaults_applied ?? {},
    effectiveConfig: row.effective_config ?? {},
    result: row.result,
    resultDisplaySummary: row.result_display_summary,
    inputSchemaVersion: row.input_schema_version,
    outputSchemaVersion: row.output_schema_version,
    hashes: {
      request: row.request_hash,
      input: row.input_hash,
      output: row.output_hash,
      config: row.config_hash,
      snapshots: row.snapshot_set_hash,
      provenance: row.provenance_hash,
      executionManifest: row.execution_manifest_hash,
    },
    provenanceStatus: row.provenance_status,
    missingProvenance: missingProvenance(row),
    runtimeManifest: row.runtime_manifest ?? {},
    replayOfRunId: row.replay_of_run_id,
    replayResult: row.replay_result,
    replayDiff: row.replay_diff ?? [],
    replayUnavailableReason: row.replay_unavailable_reason,
    errorCode: row.error_code,
    errorStage: row.error_stage,
    safeErrorMessage: row.safe_error_message,
    // WP-13：把 skill 审计列带出 detail 映射；旧行（pre-0010）保持安全默认值。
    skillId: row.skill_id ?? null,
    runtimeKind: row.runtime_kind ?? "model",
    parentRunId: row.parent_run_id ?? null,
    context: row.context ?? null,
    versionTuple: row.version_tuple ?? null,
    checks: row.checks ?? [],
    warnings: row.warnings ?? [],
    sourceReferences: row.source_references ?? [],
    workflowRevision: row.workflow_revision ?? null,
    // WP-2E：handoff 派生列；旧行（pre-0016）保持 null。
    parentWorkflowRunId: row.parent_workflow_run_id ?? null,
    workflowChildRunId: row.workflow_child_run_id ?? null,
  };
}

function toList(detail: RunDetail): RunListItem {
  return {
    id: detail.id,
    userId: detail.userId,
    modelId: detail.modelId,
    modelName: detail.modelName,
    modelVersion: detail.modelVersion,
    status: detail.status,
    createdAt: detail.createdAt,
    resultDisplaySummary: detail.resultDisplaySummary,
    provenanceStatus: detail.provenanceStatus,
    replayOfRunId: detail.replayOfRunId,
    replayResult: detail.replayResult,
  };
}

async function versionsFor(client: SupabaseClient, rows: RunRow[]): Promise<Map<string, VersionRow>> {
  const ids = [...new Set(rows.map((row) => row.model_version_id))];
  if (ids.length === 0) return new Map();
  const { data, error } = await client.from("model_versions").select(VERSION_SELECT).in("id", ids);
  if (error) throw dbError();
  return new Map(((data ?? []) as unknown as VersionRow[]).map((row) => [row.id, row]));
}

function rpcQuery(query: RunHistoryQuery) {
  return {
    p_model_id: query.modelId,
    p_from: query.from,
    p_to: query.to,
    p_cursor_created_at: query.cursor?.createdAt ?? null,
    p_cursor_id: query.cursor?.id ?? null,
    p_limit: query.limit + 1,
  };
}

export class SupabaseRunHistoryStore {
  constructor(private readonly client: SupabaseClient) {}

  private async mapRpcRows(data: unknown): Promise<RunListItem[]> {
    const rows = (data ?? []) as RunRow[];
    const versions = await versionsFor(this.client, rows);
    return rows.map((row) => {
      const version = versions.get(row.model_version_id);
      if (!version) throw dbError();
      return toList(toDetail(row, version));
    });
  }

  async listOwn(query: RunHistoryQuery): Promise<RunListItem[]> {
    const { data, error } = await this.client.rpc("list_own_model_runs", rpcQuery(query));
    if (error) throw dbError();
    return this.mapRpcRows(data);
  }

  async listAdmin(
    actorUserId: string,
    purposeCode: string,
    correlationId: string,
    query: RunHistoryQuery,
  ): Promise<RunListItem[]> {
    const { data, error } = await this.client.rpc("admin_list_model_runs", {
      p_actor_user_id: actorUserId,
      p_purpose_code: purposeCode,
      ...rpcQuery(query),
      p_correlation_id: correlationId,
    });
    if (error) throw dbError();
    return this.mapRpcRows(data);
  }

  async getOwn(userId: string, runId: string): Promise<RunDetail | null> {
    const { data, error } = await this.client
      .from("model_runs")
      .select(DETAIL_SELECT)
      .eq("id", runId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw dbError();
    return data ? toDetail(data as unknown as RunRow) : null;
  }

  async getAdmin(
    actorUserId: string,
    runId: string,
    purposeCode: string,
    correlationId: string,
  ): Promise<RunDetail | null> {
    const { data, error } = await this.client.rpc("admin_read_run", {
      p_actor_user_id: actorUserId,
      p_run_id: runId,
      p_purpose_code: purposeCode,
      p_correlation_id: correlationId,
    });
    if (error) {
      if (error.code === "P0002") return null;
      throw dbError();
    }
    const raw = Array.isArray(data) ? data[0] : data;
    if (!raw) return null;
    const row = raw as unknown as RunRow;
    const versions = await versionsFor(this.client, [row]);
    const version = versions.get(row.model_version_id);
    if (!version) throw dbError();
    return toDetail(row, version);
  }
}

export function encodeRunCursor(item: Pick<RunListItem, "createdAt" | "id">): string {
  return btoa(JSON.stringify({ createdAt: item.createdAt, id: item.id }))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

export function decodeRunCursor(value: string): RunCursor | null {
  try {
    const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const parsed = JSON.parse(atob(padded)) as Record<string, unknown>;
    if (
      typeof parsed.createdAt !== "string" || !Number.isFinite(Date.parse(parsed.createdAt)) ||
      typeof parsed.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parsed.id)
    ) return null;
    return { createdAt: new Date(parsed.createdAt).toISOString(), id: parsed.id };
  } catch {
    return null;
  }
}
