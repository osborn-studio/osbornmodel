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

describe("评审对抗样本：RPC 结果行的完整递归契约（fail-closed）", () => {
  const runId = newRunId(21);
  /** 规范合法的丰富状态：覆盖全部集合字段与 snapshotCores 递归内层。 */
  const validState = (): Record<string, unknown> => {
    const base = structuredClone(
      createBuffettRun(createPayload(runId, "adv-create-key")),
    ) as unknown as Record<string, unknown>;
    const core = { ...structuredClone(base), revision: 0, snapshotCores: [] };
    return {
      ...base,
      breakers: [{ breakerId: "T1", status: "pass" }],
      limitations: ["样本局限"],
      blockers: [{ code: "G2", message: "证据不足" }],
      childRunIds: ["child-run-1"],
      childRuns: [
        {
          childRunId: "child-run-1",
          skillId: "equity.cxmt-double-band",
          mode: "sandbox",
          status: "running",
          terminalShare: 0.5,
          checks: [
            {
              id: "chk-1",
              scope: "engine",
              severity: "info",
              status: "pass",
              observed: 1,
              expected: 1,
              tolerance: 0,
              message: "ok",
              blocking: false,
            },
          ],
        },
      ],
      overrides: [
        {
          operator: "ops@example.com",
          timestamp: "2026-01-01T00:00:00Z",
          reason: "评审样本",
          remainingRisks: ["残留风险"],
        },
      ],
      transitions: [
        {
          sequence: 1,
          revision: 1,
          actionType: "complete-identity",
          idempotencyKey: "t:adv-key-0001",
          canonicalPayload: '{"type":"complete-identity"}',
          fromPhase: "P0",
          toPhase: "P1",
        },
      ],
      snapshotCores: [{ revision: 0, core }],
    };
  };
  const validCommand: TransitionBuffettCommand = {
    ownerId: OWNER_A,
    runId,
    expectedRevision: 0,
    nextRevision: 1,
    idempotencyKey: "adv-key-0001",
    payloadHash: "sha256:" + "0".repeat(64),
    action: { type: "complete-identity" },
    resultingState: validState() as never,
  };

  function row(state: unknown, overrides: Record<string, unknown> = {}): unknown[] {
    return [{ run_id: runId, resulting_state: state, revision: 0, deduplicated: true, ...overrides }];
  }

  it("规范合法状态成功且原样返回（零改写）", async () => {
    const state = validState();
    const sim = new FakeSupabase();
    sim.transitionOverride = row(state);
    const commit = await makeStore(sim).applyTransition(validCommand);
    expect(commit).toEqual({ runId, resultingState: state, revision: 0, deduplicated: true });
    expect(commit.resultingState).toBe(state);
  });

  const adversarial: Array<{ label: string; rows: unknown; command?: TransitionBuffettCommand }> = [
    // ── 身份：大写 / 非 UUID ──
    { label: "row run_id 大写非规范", rows: row(validState(), { run_id: runId.toUpperCase() }) },
    { label: "state.runId 大写非规范", rows: row({ ...validState(), runId: runId.toUpperCase() }) },
    {
      label: "命令 runId 非 UUID（行与其一致也拒绝）",
      rows: (() => {
        const state = { ...validState(), runId: "not-a-uuid" };
        return [{ run_id: "not-a-uuid", resulting_state: state, revision: 0, deduplicated: true }];
      })(),
      command: { ...validCommand, runId: "not-a-uuid" },
    },
    {
      label: "state.runId 非 UUID 花括号形式",
      rows: row({ ...validState(), runId: `{${runId}}` }),
    },
    // ── 顶层必需字段缺失 ──
    ...[
      "resultKind", "runId", "revision", "version", "phase", "inputSchemaVersion",
      "subject", "subjectComplete", "researchObjective", "researchScope",
      "knownLimitations", "gates", "evidence", "recommendedSkillIds", "selectedSkillIds",
      "childRuns", "childRunIds", "breakers", "limitations", "overrides",
      "reportStatus", "blockers", "transitions", "idempotency", "snapshotCores",
    ].map((field) => ({
      label: `缺顶层必需字段 ${field}`,
      rows: row((() => { const s = validState(); delete s[field]; return s; })()),
    })),
    // ── VersionTuple：篡改 / 不完整 / 注入 ──
    ...([
      ["skillVersion", "0.2.0"],
      ["engineVersion", "9.9.9"],
      ["inputSchemaVersion", "2.0.0"],
      ["outputSchemaVersion", "0.0.1"],
      ["releaseDigest", `sha256:${"f".repeat(64)}`],
    ] as const).map(([field, value]) => ({
      label: `篡改 version.${field}`,
      rows: row((() => {
        const s = validState();
        (s.version as Record<string, unknown>)[field] = value;
        return s;
      })()),
    })),
    {
      label: "version 缺 releaseDigest",
      rows: row((() => {
        const s = validState();
        delete (s.version as Record<string, unknown>).releaseDigest;
        return s;
      })()),
    },
    {
      label: "version 注入未知键 sourceModelVersion",
      rows: row((() => {
        const s = validState();
        (s.version as Record<string, unknown>).sourceModelVersion = "1";
        return s;
      })()),
    },
    // ── 嵌套必需字段缺失 / 未知键 ──
    { label: "gates[0] 缺 status", rows: row((() => { const s = validState() as Record<string, unknown>; const gates = structuredClone(s.gates as Array<Record<string, unknown>>); delete gates[0].status; return { ...s, gates }; })()) },
    { label: "evidence[0] 缺 confidence", rows: row((() => { const s = validState() as Record<string, unknown>; const ev = structuredClone(s.evidence as Array<Record<string, unknown>>); delete ev[0].confidence; return { ...s, evidence: ev }; })()) },
    { label: "evidence[0] 注入未知键", rows: row((() => { const s = validState() as Record<string, unknown>; const ev = structuredClone(s.evidence as Array<Record<string, unknown>>); ev[0] = { ...ev[0], injected: true }; return { ...s, evidence: ev }; })()) },
    { label: "subject 注入未知键", rows: row({ ...validState(), subject: { ...(validState().subject as object), extra: 1 } }) },
    { label: "顶层注入未知键", rows: row({ ...validState(), injected: "x" }) },
    { label: "breakers[0] 注入未知键", rows: row((() => { const s = validState() as Record<string, unknown>; return { ...s, breakers: [{ ...(s.breakers as object[])[0], extra: 1 }] }; })()) },
    { label: "childRuns[0] 缺 checks", rows: row((() => { const s = validState() as Record<string, unknown>; const children = structuredClone(s.childRuns as Array<Record<string, unknown>>); delete children[0].checks; return { ...s, childRuns: children }; })()) },
    { label: "transitions[0] 缺 actionType", rows: row((() => { const s = validState() as Record<string, unknown>; const t = structuredClone(s.transitions as Array<Record<string, unknown>>); delete t[0].actionType; return { ...s, transitions: t }; })()) },
    { label: "overrides[0] 缺 remainingRisks", rows: row((() => { const s = validState() as Record<string, unknown>; const o = structuredClone(s.overrides as Array<Record<string, unknown>>); delete o[0].remainingRisks; return { ...s, overrides: o }; })()) },
    { label: "gates[0].items[0] 注入未知键", rows: row((() => { const s = validState() as Record<string, unknown>; const gates = structuredClone(s.gates as Array<{ items: object[] }>) as Array<{ items: Array<Record<string, unknown>> }>; gates[0].items[0] = { ...gates[0].items[0], extra: 1 }; return { ...s, gates }; })()) },
    // ── 数值：NaN / Infinity / 小数 ──
    { label: "childRuns[0].terminalShare 为 NaN", rows: row((() => { const s = validState() as Record<string, unknown>; const children = structuredClone(s.childRuns as Array<Record<string, unknown>>); children[0].terminalShare = NaN; return { ...s, childRuns: children }; })()) },
    { label: "childRuns[0].terminalShare 为 Infinity", rows: row((() => { const s = validState() as Record<string, unknown>; const children = structuredClone(s.childRuns as Array<Record<string, unknown>>); children[0].terminalShare = Infinity; return { ...s, childRuns: children }; })()) },
    { label: "childRuns[0].terminalShare 为负数（-0.01）", rows: row((() => { const s = validState() as Record<string, unknown>; const children = structuredClone(s.childRuns as Array<Record<string, unknown>>); children[0].terminalShare = -0.01; return { ...s, childRuns: children }; })()) },
    { label: "childRuns[0].terminalShare 大于 1（1.0001）", rows: row((() => { const s = validState() as Record<string, unknown>; const children = structuredClone(s.childRuns as Array<Record<string, unknown>>); children[0].terminalShare = 1.0001; return { ...s, childRuns: children }; })()) },
    { label: "evidence[0].value 为 NaN", rows: row((() => { const s = validState() as Record<string, unknown>; const ev = structuredClone(s.evidence as Array<Record<string, unknown>>); ev[0] = { ...ev[0], value: NaN }; return { ...s, evidence: ev }; })()) },
    { label: "audit tolerance 为 -1（负界）", rows: row((() => { const s = validState() as Record<string, unknown>; const gates = structuredClone(s.gates as Array<{ items: Array<Record<string, unknown>> }>) as Array<{ items: Array<Record<string, unknown>> }>; gates[0].items = [{ ...gates[0].items[0], tolerance: -1 }]; return { ...s, gates }; })()) },
    {
      label: "行与状态 revision 均为小数",
      rows: (() => { const s = { ...validState(), revision: 0.5 }; return [{ run_id: runId, resulting_state: s, revision: 0.5, deduplicated: true }]; })(),
    },
    { label: "snapshotCores[0].revision 为小数", rows: row((() => { const s = validState() as Record<string, unknown>; return { ...s, snapshotCores: [{ ...(s.snapshotCores as object[])[0], revision: 0.5 }] }; })()) },
    { label: "snapshotCores[0].core.revision 为小数", rows: row((() => { const s = validState() as Record<string, unknown>; const sc = (s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]; return { ...s, snapshotCores: [{ ...sc, core: { ...sc.core, revision: 0.5 } }] }; })()) },
    // ── snapshotCores 畸形 ──
    { label: "snapshotCores[0] 缺 core", rows: row((() => { const s = validState() as Record<string, unknown>; return { ...s, snapshotCores: [{ revision: 0 }] }; })()) },
    { label: "snapshotCores[0].core 注入未知键", rows: row((() => { const s = validState() as Record<string, unknown>; const sc = (s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]; return { ...s, snapshotCores: [{ ...sc, core: { ...sc.core, injected: 1 } }] }; })()) },
    { label: "snapshotCores 内层 core 再嵌套 snapshotCores（递归）", rows: row((() => { const s = validState() as Record<string, unknown>; const sc = (s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]; return { ...s, snapshotCores: [{ ...sc, core: { ...sc.core, snapshotCores: [sc] } }] }; })()) },
    // ── snapshotCores 关系完整性（根状态不变量） ──
    { label: "快照 revision 与 core.revision 不一致", rows: row((() => { const s = validState() as Record<string, unknown>; const sc = structuredClone((s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]); sc.core.revision = 1; return { ...s, snapshotCores: [sc] }; })()) },
    { label: "快照 core 属于跨 run 的 UUID 身份", rows: row((() => { const s = validState() as Record<string, unknown>; const sc = structuredClone((s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]); sc.core.runId = newRunId(99); return { ...s, snapshotCores: [sc] }; })()) },
    { label: "快照 revision 重复", rows: row((() => { const s = validState() as Record<string, unknown>; const sc = structuredClone((s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]); return { ...s, snapshotCores: [sc, structuredClone(sc)] }; })()) },
    {
      label: "快照 revision 乱序（非严格递增）",
      rows: (() => {
        const s = { ...validState(), revision: 2 } as Record<string, unknown>;
        const sc0 = structuredClone((s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]);
        const sc1 = structuredClone(sc0);
        sc1.revision = 2;
        sc1.core.revision = 2;
        return [{ run_id: runId, resulting_state: { ...s, snapshotCores: [sc1, sc0] }, revision: 2, deduplicated: true }];
      })(),
      command: { ...validCommand, nextRevision: 2 },
    },
    { label: "快照 revision 超过顶层 revision（未来快照）", rows: row((() => { const s = validState() as Record<string, unknown>; const sc = structuredClone((s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]); sc.revision = 1; sc.core.revision = 1; return { ...s, snapshotCores: [sc] }; })()) },
    { label: "快照 core.inputSchemaVersion 与顶层不一致", rows: row((() => { const s = { ...validState(), inputSchemaVersion: "1.0.0" } as Record<string, unknown>; const sc = structuredClone((s.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]); sc.core.inputSchemaVersion = "0.9.0"; return { ...s, snapshotCores: [sc] }; })()) },
    { label: "快照 core.version.releaseDigest 与顶层不一致", rows: row((() => { const s = validState() as Record<string, unknown>; const sc = structuredClone((s.snapshotCores as Array<{ revision: number; core: { version: Record<string, unknown> } }>)[0]); sc.core.version.releaseDigest = `sha256:${"a".repeat(64)}`; return { ...s, snapshotCores: [sc] }; })()) },
    // ── 数组 / 布尔 / 枚举严格性 ──
    { label: "subjectComplete 为字符串", rows: row({ ...validState(), subjectComplete: "true" }) },
    { label: "reportStatus 为数组", rows: row({ ...validState(), reportStatus: ["pending"] }) },
    { label: "phase 为数字", rows: row({ ...validState(), phase: 3 }) },
    { label: "knownLimitations 为字符串非数组", rows: row({ ...validState(), knownLimitations: "limitation" }) },
    { label: "gates 为对象非数组", rows: row({ ...validState(), gates: { G2: "not-run" } }) },
    { label: "inputSchemaVersion 非规范字面量", rows: row({ ...validState(), inputSchemaVersion: "1.0.1" }) },
    { label: "breakers[0].status 非法枚举值", rows: row((() => { const s = validState() as Record<string, unknown>; return { ...s, breakers: [{ ...(s.breakers as object[])[0], status: "trip" }] }; })()) },
    { label: "childRuns[0].mode 非法枚举值", rows: row((() => { const s = validState() as Record<string, unknown>; const children = structuredClone(s.childRuns as Array<Record<string, unknown>>); children[0].mode = "prod"; return { ...s, childRuns: children }; })()) },
    { label: "deduplicated 为 1（非严格布尔）", rows: row(validState(), { deduplicated: 1 }) },
  ];

  it("全部对抗样本 → BuffettStoreError(DATABASE)，绝不剥离/改写后放行", async () => {
    for (const { label, rows, command } of adversarial) {
      const sim = new FakeSupabase();
      sim.transitionOverride = rows;
      const store = makeStore(sim);
      await expect(store.applyTransition(command ?? validCommand), `case: ${label}`).rejects.toMatchObject({
        name: "BuffettStoreError",
        kind: "DATABASE",
      });
    }
  });

  it("边界合法：terminalShare 恰为 0 与 1 都被接受且原样返回", async () => {
    for (const boundary of [0, 1]) {
      const state = validState();
      (state.childRuns as Array<Record<string, unknown>>)[0].terminalShare = boundary;
      const sim = new FakeSupabase();
      sim.transitionOverride = row(state);
      const commit = await makeStore(sim).applyTransition(validCommand);
      expect((commit.resultingState.childRuns[0].terminalShare)).toBe(boundary);
      expect(commit.resultingState).toBe(state);
    }
  });

  it("边界合法：多快照规范状态（revision 严格递增且 ≤ 顶层）被接受且原样返回", async () => {
    const state = { ...validState(), revision: 2 } as Record<string, unknown>;
    const base = validState() as Record<string, unknown>;
    const sc0 = structuredClone((base.snapshotCores as Array<{ revision: number; core: Record<string, unknown> }>)[0]);
    const sc1 = structuredClone(sc0);
    sc1.revision = 1;
    sc1.core.revision = 1;
    state.snapshotCores = [sc0, sc1];
    const sim = new FakeSupabase();
    sim.transitionOverride = [{ run_id: runId, resulting_state: state, revision: 2, deduplicated: true }];
    const commit = await makeStore(sim).applyTransition({ ...validCommand, nextRevision: 2 });
    expect(commit.revision).toBe(2);
    expect(commit.resultingState).toBe(state);
    expect(commit.resultingState.snapshotCores).toHaveLength(2);
  });
});
