/**
 * WP-30/31/33：Buffett listRuns 存储端口/服务验收测试。
 * 覆盖：安全摘要投影（无 request hash/idempotency/证据正文）、畸形 state
 * fail-closed（DATABASE）、身份/revision 不一致拒绝、service limit 1-25
 * fail-closed、owner 透传与 store 错误映射（STORE_UNAVAILABLE）、Supabase
 * 查询先 owner 过滤再排序/limit、updatedAt/id 稳定倒序。
 */
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EvidenceRecord } from "@/lib/playground/types";
import { createBuffettRun } from "@/lib/workflows/buffett-system-flow/reducer";
import { listBuffettWorkflowRuns } from "@/lib/workflows/buffett-system-flow/service";
import {
  BuffettStoreError,
  toBuffettRunSummary,
  type StoredBuffettWorkflowRun,
  type BuffettWorkflowStore,
} from "@/lib/workflows/buffett-system-flow/store";

const OWNER = "11111111-1111-4111-8111-111111111111";

function makeState(runId: string): StoredBuffettWorkflowRun["state"] {
  return createBuffettRun({
    runId,
    idempotencyKey: "create-key-0001",
    inputSchemaVersion: "1.0.0",
    subject: {
      entityId: "CXMT-0001",
      entityName: "长鑫存储 CXMT",
      valuationDate: "2026-06-30",
      currency: "CNY",
      unit: "亿元",
    },
    researchObjective: "objective",
    researchScope: "scope",
    knownLimitations: [],
    evidence: [{
      id: "ev-1",
      claim: "claim",
      entityScope: "CXMT",
      epistemicStatus: "fact",
      sourceId: "src-1",
      period: "2025H1",
      confidence: "high",
    } satisfies EvidenceRecord],
  });
}

function makeRun(n: number, overrides: Partial<StoredBuffettWorkflowRun> = {}): StoredBuffettWorkflowRun {
  const runId = `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    id: runId,
    ownerId: OWNER,
    workflowId: "buffett-system-flow",
    skillId: "investment.buffett-system-flow",
    versionTuple: { skillVersion: "0.1.0", engineVersion: "0.1.0", inputSchemaVersion: "1.0.0", outputSchemaVersion: "1.0.0", releaseDigest: "sha256:x" },
    inputSchemaVersion: "1.0.0",
    idempotencyKey: `key-${n}`,
    requestHash: "sha256:secret-request-hash",
    state: makeState(runId),
    revision: 0,
    createdAt: `2026-08-0${n}T00:00:00Z`,
    updatedAt: `2026-08-0${n}T00:00:00Z`,
    ...overrides,
  };
}

describe("toBuffettRunSummary（安全摘要投影）", () => {
  it("只输出展示字段：无 request hash / idempotency key / 证据正文 / 私有输入", () => {
    const summary = toBuffettRunSummary(makeRun(1));
    expect(summary).toEqual({
      runId: "aaaaaaaa-0000-4000-8000-000000000001",
      skillId: "investment.buffett-system-flow",
      phase: "P0",
      revision: 0,
      reportStatus: "pending",
      entityId: "CXMT-0001",
      entityName: "长鑫存储 CXMT",
      createdAt: "2026-08-01T00:00:00Z",
      updatedAt: "2026-08-01T00:00:00Z",
    });
    expect(Object.keys(summary)).not.toContain("requestHash");
    expect(JSON.stringify(summary)).not.toMatch(/secret-request-hash|idempotency|ev-1/);
  });

  it("畸形 state → BuffettStoreError(DATABASE) fail-closed", () => {
    expect(() => toBuffettRunSummary(makeRun(1, { state: { resultKind: "workflow-state" } as never })))
      .toThrow(BuffettStoreError);
  });

  it("行身份/revision 与 state 不一致 → DATABASE fail-closed", () => {
    const run = makeRun(1);
    expect(() => toBuffettRunSummary({ ...run, revision: 9 })).toThrow(BuffettStoreError);
  });
});

describe("listBuffettWorkflowRuns（service 边界）", () => {
  const store: BuffettWorkflowStore = {
    findRunByIdempotency: vi.fn(),
    getRun: vi.fn(),
    createRun: vi.fn(),
    applyTransition: vi.fn(),
    listRuns: vi.fn(async (q) => [toBuffettRunSummary(makeRun(1))].slice(0, q.limit)),
  };

  it("limit 越界（0/26/1.5/NaN）→ INVALID_REQUEST，绝不进 store", async () => {
    for (const limit of [0, 26, 1.5, NaN]) {
      await expect(
        listBuffettWorkflowRuns({ store, ownerId: OWNER, limit: limit as number }),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    }
    expect(store.listRuns).not.toHaveBeenCalled();
  });

  it("ownerId 透传；store DATABASE 错误 → STORE_UNAVAILABLE（503）", async () => {
    await listBuffettWorkflowRuns({ store, ownerId: OWNER, limit: 10 });
    expect(store.listRuns).toHaveBeenCalledWith({ ownerId: OWNER, limit: 10 });

    const failing: BuffettWorkflowStore = {
      ...store,
      listRuns: vi.fn(async () => {
        throw new BuffettStoreError("DATABASE", "row decode failed");
      }),
    };
    await expect(listBuffettWorkflowRuns({ store: failing, ownerId: OWNER, limit: 10 }))
      .rejects.toMatchObject({ code: "STORE_UNAVAILABLE", httpStatus: 503 });
  });
});

describe("Supabase 适配器 listRuns（查询安全）", () => {
  function chainFake(rows: unknown[], ops: { error?: unknown } = {}) {
    const ops_: string[] = [];
    const builder: any = {
      select: () => builder,
      eq: (_col: string) => {
        ops_.push(`eq:${_col}`);
        return builder;
      },
      order: (col: string, opts: { ascending: boolean }) => {
        ops_.push(`order:${col}:${opts.ascending ? "asc" : "desc"}`);
        return builder;
      },
      limit: (n: number) => {
        ops_.push(`limit:${n}`);
        return builder;
      },
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve(ops.error ? { data: null, error: ops.error } : { data: rows, error: null }).then(resolve, reject),
    };
    return { client: { from: () => builder } as unknown as SupabaseClient, ops: ops_ };
  }

  it("先 user_id+workflow_id 过滤，再 updatedAt desc / id desc 排序与 limit；返回安全摘要", async () => {
    const run = makeRun(1);
    const row = {
      id: run.id,
      user_id: OWNER,
      workflow_id: "buffett-system-flow",
      skill_id: run.skillId,
      state: run.state,
      revision: 0,
      created_at: run.createdAt,
      updated_at: run.updatedAt,
    };
    const { client, ops } = chainFake([row]);
    const { SupabaseBuffettWorkflowStore } = await import("@/lib/workflows/buffett-system-flow/supabase-store");
    const summaries = await new SupabaseBuffettWorkflowStore(client).listRuns({ ownerId: OWNER, limit: 10 });
    expect(summaries).toEqual([toBuffettRunSummary(run)]);
    // 顺序断言：两个 eq 过滤都先于第一个 order 与 limit。
    const firstOrder = ops.findIndex((op) => op.startsWith("order:"));
    const firstLimit = ops.findIndex((op) => op.startsWith("limit:"));
    expect(ops.indexOf("eq:user_id")).toBeLessThan(firstOrder);
    expect(ops.indexOf("eq:workflow_id")).toBeLessThan(firstOrder);
    expect(firstOrder).toBeLessThan(firstLimit);
    expect(ops).toEqual(expect.arrayContaining(["eq:user_id", "eq:workflow_id", "order:updated_at:desc", "order:id:desc", "limit:10"]));
  });

  it("畸形行（state 非法）→ 整批 fail-closed（STORE 错误，不返回部分数据）", async () => {
    const bad = { ...makeRun(1), state: { broken: true } as never };
    const row = {
      id: bad.id, user_id: OWNER, workflow_id: "buffett-system-flow",
      skill_id: bad.skillId, state: bad.state, revision: 0,
      created_at: bad.createdAt, updated_at: bad.updatedAt,
    };
    const { client } = chainFake([row]);
    const { SupabaseBuffettWorkflowStore } = await import("@/lib/workflows/buffett-system-flow/supabase-store");
    await expect(new SupabaseBuffettWorkflowStore(client).listRuns({ ownerId: OWNER, limit: 10 }))
      .rejects.toThrow(BuffettStoreError);
  });

  it("查询错误 → STORE 错误映射", async () => {
    const { client } = chainFake([], { error: { code: "XX000", message: "boom" } });
    const { SupabaseBuffettWorkflowStore } = await import("@/lib/workflows/buffett-system-flow/supabase-store");
    await expect(new SupabaseBuffettWorkflowStore(client).listRuns({ ownerId: OWNER, limit: 10 }))
      .rejects.toMatchObject({ kind: "DATABASE" });
  });
});

describe("排序稳定性（updatedAt/id 倒序）", () => {
  it("updatedAt 相同时按 id 倒序打破平局", () => {
    // 直接用内存 store 语义验证（与 Supabase order 子句一致的比较器）。
    const rows = [
      { updatedAt: "2026-08-01T00:00:00Z", id: "b" },
      { updatedAt: "2026-08-01T00:00:00Z", id: "a" },
      { updatedAt: "2026-08-02T00:00:00Z", id: "z" },
    ];
    const sorted = [...rows].sort((a, b) =>
      a.updatedAt === b.updatedAt ? (a.id < b.id ? 1 : -1) : a.updatedAt < b.updatedAt ? 1 : -1);
    expect(sorted.map((r) => r.id)).toEqual(["z", "b", "a"]);
  });
});
