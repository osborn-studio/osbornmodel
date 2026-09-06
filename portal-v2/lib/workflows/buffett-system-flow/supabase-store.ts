/**
 * WP-2B persistence：Buffett workflow 存储的生产适配器（service-role 客户端）。
 * 所有写路径走 service-role-only SECURITY DEFINER RPC（migration 0015）；
 * 读取按 ownerId 过滤，跨 owner 与不存在不可区分。
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BuffettStoreError,
  parseBuffettTransitionCommit,
  toBuffettRunSummary,
  type BuffettRunSummary,
  type BuffettRunListQuery,
  type BuffettTransitionCommit,
  type BuffettWorkflowStore,
  type StoredBuffettWorkflowRun,
} from "./store";
import type { CreateBuffettRunCommand, TransitionBuffettCommand } from "./store";
import type { BuffettRunState } from "./definition";
import type { VersionTuple } from "@/lib/playground/types";

interface WorkflowRunRow {
  id: string;
  user_id: string;
  workflow_id: string;
  skill_id: string;
  version_tuple: VersionTuple;
  input_schema_version: string;
  idempotency_key: string;
  request_hash: string;
  state: BuffettRunState;
  revision: number;
  created_at: string;
  updated_at: string;
}

const RUN_SELECT =
  "id,user_id,workflow_id,skill_id,version_tuple,input_schema_version,idempotency_key,request_hash,state,revision,created_at,updated_at";

function toStored(row: WorkflowRunRow): StoredBuffettWorkflowRun {
  return {
    id: row.id,
    ownerId: row.user_id,
    workflowId: row.workflow_id,
    skillId: row.skill_id,
    versionTuple: row.version_tuple,
    inputSchemaVersion: row.input_schema_version,
    idempotencyKey: row.idempotency_key,
    requestHash: row.request_hash,
    state: row.state,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

type PostgresError = { code?: string; message?: string } | null | undefined;

function storeError(operation: string, error: PostgresError): BuffettStoreError {
  const code = error?.code ?? "";
  const message = String(error?.message ?? "");
  if (code === "23505" || message.includes("IDEMPOTENCY_CONFLICT")) {
    return new BuffettStoreError("IDEMPOTENCY_CONFLICT", message || operation);
  }
  if (code === "40001" || code === "PT409" || message.includes("WORKFLOW_REVISION_CONFLICT")) {
    return new BuffettStoreError("REVISION_CONFLICT", message || operation);
  }
  if (code === "P0002" || message.includes("WORKFLOW_RUN_NOT_FOUND")) {
    return new BuffettStoreError("NOT_FOUND", message || operation);
  }
  return new BuffettStoreError("DATABASE", message || operation);
}

export class SupabaseBuffettWorkflowStore implements BuffettWorkflowStore {
  constructor(private readonly client: SupabaseClient) {}

  async findRunByIdempotency(ownerId: string, idempotencyKey: string): Promise<StoredBuffettWorkflowRun | null> {
    const { data, error } = await this.client
      .from("workflow_runs")
      .select(RUN_SELECT)
      .eq("user_id", ownerId)
      .eq("workflow_id", "buffett-system-flow")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (error) throw storeError("findRunByIdempotency", error);
    return data ? toStored(data as unknown as WorkflowRunRow) : null;
  }

  async getRun(ownerId: string, runId: string): Promise<StoredBuffettWorkflowRun | null> {
    const { data, error } = await this.client
      .from("workflow_runs")
      .select(RUN_SELECT)
      .eq("id", runId)
      .eq("user_id", ownerId)
      .eq("workflow_id", "buffett-system-flow")
      .maybeSingle();
    if (error) throw storeError("getRun", error);
    return data ? toStored(data as unknown as WorkflowRunRow) : null;
  }

  async createRun(command: CreateBuffettRunCommand): Promise<StoredBuffettWorkflowRun> {
    const { data: runId, error } = await this.client.rpc("create_buffett_workflow_run", {
      p_user_id: command.ownerId,
      p_run_id: command.runId,
      p_idempotency_key: command.idempotencyKey,
      p_request_hash: command.requestHash,
      p_input_schema_version: command.inputSchemaVersion,
      p_version_tuple: command.versionTuple as unknown as Record<string, unknown>,
      p_state: command.state as unknown as Record<string, unknown>,
    });
    if (error || typeof runId !== "string") throw storeError("createRun", error);
    return this.reRead(runId);
  }

  /**
   * 转移 RPC 直接返回类型化不可变结果集
   * `{run_id, resulting_state, revision, deduplicated}`；适配器严格校验该行并
   * 直接消费 —— 转移 RPC 之后绝不回读 workflow_runs（无 mutable-head 重读窗口）。
   */
  async applyTransition(command: TransitionBuffettCommand): Promise<BuffettTransitionCommit> {
    const { data, error } = await this.client.rpc("transition_buffett_workflow_run", {
      p_user_id: command.ownerId,
      p_run_id: command.runId,
      p_expected_revision: command.expectedRevision,
      p_next_revision: command.nextRevision,
      p_idempotency_key: command.idempotencyKey,
      p_payload_hash: command.payloadHash,
      p_action: command.action as unknown as Record<string, unknown>,
      p_resulting_state: command.resultingState as unknown as Record<string, unknown>,
    });
    if (error) throw storeError("applyTransition", error);
    return parseBuffettTransitionCommit(data, command.runId, command.nextRevision);
  }

  private async reRead(runId: string): Promise<StoredBuffettWorkflowRun> {
    const { data, error } = await this.client
      .from("workflow_runs")
      .select(RUN_SELECT)
      .eq("id", runId)
      .maybeSingle();
    if (error || !data) throw storeError("reRead", error);
    return toStored(data as unknown as WorkflowRunRow);
  }


  /**
   * WP-30/31/33：owner-scoped 列表。查询先以 user_id + workflow_id 过滤，再
   * order(updated_at desc, id desc) + limit；每行 state 经完整内核契约解码，
   * 畸形行 fail-closed 抛 DATABASE（整批拒绝，绝不返回部分/改写数据）。
   */
  async listRuns(query: BuffettRunListQuery): Promise<BuffettRunSummary[]> {
    const { data, error } = await this.client
      .from("workflow_runs")
      .select("id,user_id,workflow_id,skill_id,state,revision,created_at,updated_at")
      .eq("user_id", query.ownerId)
      .eq("workflow_id", "buffett-system-flow")
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(query.limit);
    if (error) throw storeError("listRuns", error);
    if (!Array.isArray(data)) {
      throw storeError("listRuns", { message: "non-array result set" });
    }
    return data.map((row) => {
      const raw = row as unknown as Omit<WorkflowRunRow,
        "version_tuple" | "input_schema_version" | "idempotency_key" | "request_hash">;
      return toBuffettRunSummary({
        id: raw.id,
        ownerId: raw.user_id,
        workflowId: raw.workflow_id,
        skillId: raw.skill_id,
        versionTuple: {} as VersionTuple,
        inputSchemaVersion: "",
        idempotencyKey: "",
        requestHash: "",
        state: raw.state,
        revision: Number(raw.revision),
        createdAt: raw.created_at,
        updatedAt: raw.updated_at,
      });
    });
  }
}
