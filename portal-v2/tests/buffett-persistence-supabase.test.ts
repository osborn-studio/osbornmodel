/**
 * WP-2C persistence repair：生产 Supabase 适配器的仿真测试。
 *
 * 用最小 fake SupabaseClient（忠实模拟 migration 0015 的 RPC 原子顺序与
 * 返回契约）驱动 SupabaseBuffettWorkflowStore + service：
 *   * A → B → 过期 expectedRevision 的 A 精确重放：得到 A 的不可变快照
 *     （deduplicated=true），且转移 RPC 之后适配器绝不回读 workflow_runs；
 *   * 畸形 RPC 结果行（多行/少行/未知键/身份不符/revision 不一致/坏状态形状）
 *     一律 fail-closed；
 *   * 适配器直接消费 transition RPC 的类型化结果（无 mutable-head 重读）。
 */
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SupabaseBuffettWorkflowStore } from "@/lib/workflows/buffett-system-flow/supabase-store";
import {
  BuffettServiceError,
  createBuffettWorkflowRun,
  transitionBuffettWorkflowRun,
} from "@/lib/workflows/buffett-system-flow/service";
import type { TransitionBuffettCommand } from "@/lib/workflows/buffett-system-flow/store";
import { createBuffettRun } from "@/lib/workflows/buffett-system-flow/reducer";
import type { CreateBuffettRunInput } from "@/lib/workflows/buffett-system-flow/definition";

const OWNER_A = "11111111-1111-4111-8111-111111111111";
const OWNER_B = "22222222-2222-4222-8222-222222222222";

function newRunId(n: number): string {
  return `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** 每次操作追加的审计日志（断言“转移 RPC 后无 workflow_runs 读”用）。 */
type OpLogEntry = { op: string; at: number };

interface FakeRunRow {
  id: string;
  user_id: string;
  workflow_id: string;
  skill_id: string;
  version_tuple: unknown;
  input_schema_version: string;
  idempotency_key: string;
  request_hash: string;
  state: unknown;
  revision: number;
  created_at: string;
  updated_at: string;
}

interface FakeTransitionRow {
  run_id: string;
  revision: number;
  idempotency_key: string;
  payload_hash: string;
  resulting_state: unknown;
}

/**
 * 忠实模拟 migration 0015：create RPC 返回 uuid；transition RPC 返回
 * {run_id, resulting_state, revision, deduplicated} 结果集，重放分支返回
 * workflow_transitions 既有不可变行（即使 expectedRevision 过期），异载荷先
 * 抛 23505，CAS 落败 40001，跨 owner/缺失 P0002。
 */
class FakeSupabase {
  readonly ops: OpLogEntry[] = [];
  private sequence = 0;
  private readonly runs = new Map<string, FakeRunRow>();
  private readonly byIdempotency = new Map<string, string>();
  private readonly transitions = new Map<string, FakeTransitionRow>();
  /** 可选脚本化的 transition 结果行（畸形行测试用）。 */
  transitionOverride: unknown = undefined;

  private log(op: string): void {
    this.sequence += 1;
    this.ops.push({ op, at: this.sequence });
  }

  rpc(fn: string, params: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message?: string } | null }> {
    this.log(`rpc:${fn}`);
    if (fn === "create_buffett_workflow_run") return this.createRun(params);
    if (fn === "transition_buffett_workflow_run") return this.transition(params);
    return Promise.resolve({ data: null, error: { message: `unknown function ${fn}` } });
  }

  from(table: string): FakeQuery {
    if (table !== "workflow_runs") throw new Error(`unexpected table ${table}`);
    this.log("select:workflow_runs");
    return new FakeQuery(this);
  }

  private createRun(params: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message?: string } | null }> {
    const pUserId = String(params.p_user_id);
    const pRunId = String(params.p_run_id);
    const pKey = String(params.p_idempotency_key);
    const scoped = `${pUserId}:buffett-system-flow:${pKey}`;
    const existingId = this.byIdempotency.get(scoped);
    if (existingId) {
      const existing = this.runs.get(existingId)!;
      if (existing.request_hash !== params.p_request_hash) {
        return Promise.resolve({ data: null, error: { code: "23505", message: "IDEMPOTENCY_CONFLICT: create key already belongs to another request" } });
      }
      return Promise.resolve({ data: existing.id, error: null });
    }
    const row: FakeRunRow = {
      id: pRunId,
      user_id: pUserId,
      workflow_id: "buffett-system-flow",
      skill_id: "investment.buffett-system-flow",
      version_tuple: params.p_version_tuple,
      input_schema_version: String(params.p_input_schema_version),
      idempotency_key: pKey,
      request_hash: String(params.p_request_hash),
      state: structuredClone(params.p_state),
      revision: 0,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    this.runs.set(row.id, row);
    this.byIdempotency.set(scoped, row.id);
    return Promise.resolve({ data: row.id, error: null });
  }

  private transition(params: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message?: string } | null }> {
    if (this.transitionOverride !== undefined) {
      return Promise.resolve({ data: this.transitionOverride, error: null });
    }
    const pUserId = String(params.p_user_id);
    const pRunId = String(params.p_run_id);
    const pKey = String(params.p_idempotency_key);
    const pPayloadHash = String(params.p_payload_hash);
    const pExpected = Number(params.p_expected_revision);
    const pNext = Number(params.p_next_revision);
    // (2)/(4) 幂等裁决（锁前/锁后语义在单线程仿真下等价）：同 key 同哈希 →
    // 不可变重放（即使 expectedRevision 过期）；异哈希 → 23505。
    const prior = this.transitions.get(`${pRunId}:${pKey}`);
    if (prior) {
      if (prior.payload_hash !== pPayloadHash) {
        return Promise.resolve({ data: null, error: { code: "23505", message: "IDEMPOTENCY_CONFLICT: transition key already belongs to another payload" } });
      }
      return Promise.resolve({
        data: [{ run_id: prior.run_id, resulting_state: structuredClone(prior.resulting_state), revision: prior.revision, deduplicated: true }],
        error: null,
      });
    }
    // (3) owner 过滤。
    const run = this.runs.get(pRunId);
    if (!run || run.user_id !== pUserId || run.workflow_id !== "buffett-system-flow") {
      return Promise.resolve({ data: null, error: { code: "P0002", message: "WORKFLOW_RUN_NOT_FOUND" } });
    }
    // (5) CAS。
    if (run.revision !== pExpected) {
      return Promise.resolve({ data: null, error: { code: "40001", message: "WORKFLOW_REVISION_CONFLICT" } });
    }
    // (7) 原子更新 + 追加；首次成功返回插入的不可变状态。
    run.state = structuredClone(params.p_resulting_state);
    run.revision = pNext;
    run.updated_at = "2026-01-02T00:00:00Z";
    this.transitions.set(`${pRunId}:${pKey}`, {
      run_id: pRunId,
      revision: pNext,
      idempotency_key: pKey,
      payload_hash: pPayloadHash,
      resulting_state: structuredClone(params.p_resulting_state),
    });
    return Promise.resolve({
      data: [{ run_id: pRunId, resulting_state: structuredClone(params.p_resulting_state), revision: pNext, deduplicated: false }],
      error: null,
    });
  }

  /** 供 FakeQuery 使用：按 id + user_id + workflow_id 过滤。 */
  selectRun(filters: Array<[string, unknown]>): { data: FakeRunRow | null; error: null } {
    const id = filters.find(([col]) => col === "id")?.[1];
    const userId = filters.find(([col]) => col === "user_id")?.[1];
    const row = typeof id === "string" ? this.runs.get(id) : undefined;
    if (!row || (userId !== undefined && row.user_id !== userId)) return { data: null, error: null };
    return { data: structuredClone(row), error: null };
  }
}

class FakeQuery {
  private readonly filters: Array<[string, unknown]> = [];
  constructor(private readonly sim: FakeSupabase) {}
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  select(_columns?: string): FakeQuery {
    return this;
  }
  eq(column: string, value: unknown): FakeQuery {
    this.filters.push([column, value]);
    return this;
  }
  async maybeSingle(): Promise<{ data: FakeRunRow | null; error: null }> {
    return this.sim.selectRun(this.filters);
  }
}

function makeStore(sim: FakeSupabase): SupabaseBuffettWorkflowStore {
  return new SupabaseBuffettWorkflowStore(sim as unknown as SupabaseClient);
}

function createPayload(runId: string, key: string): CreateBuffettRunInput {
  return {
    runId,
    idempotencyKey: key,
    inputSchemaVersion: "1.0.0",
    subject: {
      entityId: "CXMT-0001",
      entityName: "长鑫存储 CXMT",
      valuationDate: "2026-06-30",
      currency: "CNY",
      unit: "亿元",
    },
    researchObjective: "评估长鑫存储 2026H1 的内在价值区间",
    researchScope: "DRAM 行业格局 + 公司产能与盈利能力",
    knownLimitations: ["公开数据滞后一个季度"],
    evidence: [
      {
        id: "ev-1",
        claim: "2025H1 DRAM 营收同比增长",
        entityScope: "CXMT",
        epistemicStatus: "fact",
        sourceId: "src-quarterly-report",
        period: "2025H1",
        confidence: "high",
      },
    ],
  };
}

describe("生产 Supabase 适配器仿真（A → B → 过期 A 精确重放）", () => {
  it("A 成功、B 成功、过期 expectedRevision 的 A 重放返回 A 的不可变快照且 deduplicated=true", async () => {
    const sim = new FakeSupabase();
    const store = makeStore(sim);
    const runId = newRunId(1);
    const created = await createBuffettWorkflowRun({
      store,
      ownerId: OWNER_A,
      runId,
      idempotencyKey: "create-key-0001",
      rawCreateInput: createPayload(runId, "create-key-0001"),
    });
    expect(created.deduplicated).toBe(false);

    // A：complete-identity（rev0→1）。
    const a = await transitionBuffettWorkflowRun({
      store, ownerId: OWNER_A, runId,
      rawAction: { type: "complete-identity" },
      expectedRevision: 0, idempotencyKey: "sim-key-A",
    });
    expect(a.deduplicated).toBe(false);
    expect(a.revision).toBe(1);
    expect(a.state.phase).toBe("P1");

    // B：evaluate-gate G2（rev1→2）。
    const b = await transitionBuffettWorkflowRun({
      store, ownerId: OWNER_A, runId,
      rawAction: { type: "evaluate-gate", gate: "G2" },
      expectedRevision: 1, idempotencyKey: "sim-key-B",
    });
    expect(b.deduplicated).toBe(false);
    expect(b.revision).toBe(2);

    // 过期 expectedRevision=0 的 A 精确重放 → A 的不可变快照。
    const replay = await transitionBuffettWorkflowRun({
      store, ownerId: OWNER_A, runId,
      rawAction: { type: "complete-identity" },
      expectedRevision: 0, idempotencyKey: "sim-key-A",
    });
    expect(replay.deduplicated).toBe(true);
    expect(replay.revision).toBe(1);
    expect(replay.state.phase).toBe("P1");
    expect(replay.state).toEqual(a.state);

    // 重放结果直接来自转移 RPC 的不可变行：该 RPC 是最后一个操作，
    // 之后适配器绝不回读 workflow_runs（无 mutable-head 重读窗口）。
    expect(sim.ops.at(-1)!.op).toBe("rpc:transition_buffett_workflow_run");

    // 同 key 异载荷 → TRANSITION_IDEMPOTENCY_CONFLICT（先于 revision 冲突）。
    await expect(
      transitionBuffettWorkflowRun({
        store, ownerId: OWNER_A, runId,
        rawAction: { type: "record-limitation", text: "篡改载荷" },
        expectedRevision: 0, idempotencyKey: "sim-key-A",
      }),
    ).rejects.toMatchObject({ code: "TRANSITION_IDEMPOTENCY_CONFLICT" });
  });

  it("跨 owner 转移与缺失 run 都得到 RUN_NOT_FOUND（不可区分）", async () => {
    const sim = new FakeSupabase();
    const store = makeStore(sim);
    const runId = newRunId(2);
    await createBuffettWorkflowRun({
      store, ownerId: OWNER_A, runId,
      idempotencyKey: "create-key-0002",
      rawCreateInput: createPayload(runId, "create-key-0002"),
    });
    for (const ownerId of [OWNER_B, OWNER_A.replace(/1$/, "3")]) {
      await expect(
        transitionBuffettWorkflowRun({
          store, ownerId, runId,
          rawAction: { type: "complete-identity" },
          expectedRevision: 0, idempotencyKey: "idor-sim-key",
        }),
      ).rejects.toMatchObject({ code: "RUN_NOT_FOUND", httpStatus: 404 });
    }
  });

  it("CAS：不同 key 同 expectedRevision → 一成功一 WORKFLOW_REVISION_CONFLICT", async () => {
    const sim = new FakeSupabase();
    const store = makeStore(sim);
    const runId = newRunId(3);
    await createBuffettWorkflowRun({
      store, ownerId: OWNER_A, runId,
      idempotencyKey: "create-key-0003",
      rawCreateInput: createPayload(runId, "create-key-0003"),
    });
    await transitionBuffettWorkflowRun({
      store, ownerId: OWNER_A, runId,
      rawAction: { type: "complete-identity" },
      expectedRevision: 0, idempotencyKey: "cas-sim-a",
    });
    const results = await Promise.allSettled([
      transitionBuffettWorkflowRun({
        store, ownerId: OWNER_A, runId,
        rawAction: { type: "evaluate-gate", gate: "G2" },
        expectedRevision: 1, idempotencyKey: "cas-sim-b",
      }),
      transitionBuffettWorkflowRun({
        store, ownerId: OWNER_A, runId,
        rawAction: { type: "select-skills", skillIds: ["equity.cxmt-double-band"] },
        expectedRevision: 1, idempotencyKey: "cas-sim-c",
      }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0].reason as BuffettServiceError).code).toBe("WORKFLOW_REVISION_CONFLICT");
  });
});

describe("畸形 transition RPC 结果行 fail-closed", () => {
  const runId = newRunId(9);
  const baseState = createBuffettRun(createPayload(runId, "ignored"));
  const command: TransitionBuffettCommand = {
    ownerId: OWNER_A,
    runId,
    expectedRevision: 0,
    nextRevision: 1,
    idempotencyKey: "malformed-key",
    payloadHash: "sha256:" + "0".repeat(64),
    action: { type: "complete-identity" },
    resultingState: { ...baseState, revision: 1, phase: "P1" } as never,
  };

  const malformedRows: Array<{ label: string; rows: unknown }> = [
    { label: "零行", rows: [] },
    { label: "两行", rows: [
      { run_id: runId, resulting_state: command.resultingState, revision: 1, deduplicated: false },
      { run_id: runId, resulting_state: command.resultingState, revision: 1, deduplicated: false },
    ] },
    { label: "非数组", rows: { run_id: runId, resulting_state: command.resultingState, revision: 1, deduplicated: false } },
    { label: "行非对象", rows: [null] },
    { label: "未知键", rows: [{ run_id: runId, resulting_state: command.resultingState, revision: 1, deduplicated: false, extra: 1 }] },
    { label: "run_id 不匹配", rows: [{ run_id: newRunId(8), resulting_state: command.resultingState, revision: 1, deduplicated: false }] },
    { label: "deduplicated 非布尔", rows: [{ run_id: runId, resulting_state: command.resultingState, revision: 1, deduplicated: "yes" }] },
    { label: "revision 非整数", rows: [{ run_id: runId, resulting_state: command.resultingState, revision: 1.5, deduplicated: false }] },
    { label: "revision 超过 nextRevision", rows: [{ run_id: runId, resulting_state: command.resultingState, revision: 2, deduplicated: false }] },
    { label: "首次成功但 revision != nextRevision", rows: [{ run_id: runId, resulting_state: command.resultingState, revision: 0, deduplicated: false }] },
    { label: "resulting_state 缺失", rows: [{ run_id: runId, revision: 1, deduplicated: true }] },
    { label: "状态形状非法（resultKind）", rows: [{ run_id: runId, resulting_state: { ...command.resultingState, resultKind: "valuation" }, revision: 1, deduplicated: false }] },
    { label: "状态 runId 与 run_id 不一致", rows: [{ run_id: runId, resulting_state: { ...command.resultingState, runId: newRunId(7) }, revision: 1, deduplicated: false }] },
    { label: "状态 revision 与行 revision 不一致", rows: [{ run_id: runId, resulting_state: { ...command.resultingState, revision: 2 }, revision: 1, deduplicated: false }] },
    { label: "状态版本 digest 非法", rows: [{ run_id: runId, resulting_state: { ...command.resultingState, version: { ...command.resultingState.version, releaseDigest: "sha256:deadbeef" } }, revision: 1, deduplicated: false }] },
  ];

  it("全部畸形行 → BuffettStoreError(DATABASE)，绝不出部分结果", async () => {
    for (const { label, rows } of malformedRows) {
      const sim = new FakeSupabase();
      sim.transitionOverride = rows;
      const store = makeStore(sim);
      await expect(store.applyTransition(command), `case: ${label}`).rejects.toMatchObject({
        name: "BuffettStoreError",
        kind: "DATABASE",
      });
    }
  });

  it("合法重放行（revision < nextRevision, deduplicated=true）通过", async () => {
    const sim = new FakeSupabase();
    sim.transitionOverride = [{ run_id: runId, resulting_state: baseState, revision: 0, deduplicated: true }];
    const store = makeStore(sim);
    const commit = await store.applyTransition(command);
    expect(commit).toEqual({
      runId,
      resultingState: baseState,
      revision: 0,
      deduplicated: true,
    });
  });
});
