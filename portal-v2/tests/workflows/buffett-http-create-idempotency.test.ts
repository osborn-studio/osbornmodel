/**
 * WP-2D 修复回归：路由 → 真实 service 的创建幂等集成测试。
 *
 * mock auth/rate 边界，但组合真实 createBuffettWorkflowRun + 对抗性内存 store，
 * 并注入确定性双 UUID 生成器（模拟“每次尝试生成新候选 runId”的真实服务器行为）。
 * 证明：首次 POST 201；同 key 同载荷的精确重试（不同候选 UUID）→ 200 /
 * deduplicated true / 原始 runId；同 key 语义载荷变化 → 409 冲突。
 * 回归根因：runId 曾被误纳入 create 请求哈希，使“同 key 同载荷”的重试被
 * 误判为 CREATE_IDEMPOTENCY_CONFLICT。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-server", async (original) => {
  const actual = await original<typeof import("@/lib/auth-server")>();
  return { ...actual, assertSkill: vi.fn() };
});
vi.mock("@/lib/workflows/buffett-system-flow/server", () => ({
  serverBuffettWorkflowStore: vi.fn(() => {
    throw new Error("integration test must inject its own store");
  }),
  consumeBuffettWorkflowRateLimit: vi.fn(async () => true),
}));

import { assertSkill } from "@/lib/auth-server";
import { BUFFETT_INPUT_SCHEMA_VERSION } from "@/lib/workflows/buffett-system-flow/definition";
import type {
  BuffettWorkflowStore,
  CreateBuffettRunCommand,
  StoredBuffettWorkflowRun,
} from "@/lib/workflows/buffett-system-flow/store";
import { BuffettStoreError } from "@/lib/workflows/buffett-system-flow/store";
import { handleBuffettCreate } from "@/app/api/workflows/buffett-system-flow/runs/_handlers";

const USER = { id: "33333333-3333-4333-8333-333333333333", tier: "free", role: "owner", status: "active" } as const;
const CANDIDATE_A = "0b6b7c66-9c86-4c66-a4a6-1e2a3d0000aa";
const CANDIDATE_B = "5f4e3d2c-1b0a-4f0e-9d8c-7b6a5f4e3d21";
const CREATE_URL = "http://x/api/workflows/buffett-system-flow/runs";

/** 对抗性内存 store：只实现 create 断言所需端口，语义同 migration 0015 唯一约束。 */
class AdversarialMemoryBuffettStore implements BuffettWorkflowStore {
  private readonly runs = new Map<string, StoredBuffettWorkflowRun>();
  private readonly byIdempotency = new Map<string, string>();
  readonly createCalls: CreateBuffettRunCommand[] = [];

  private clone(run: StoredBuffettWorkflowRun): StoredBuffettWorkflowRun {
    return { ...run, state: structuredClone(run.state) };
  }

  async findRunByIdempotency(ownerId: string, idempotencyKey: string): Promise<StoredBuffettWorkflowRun | null> {
    const id = this.byIdempotency.get(`${ownerId}:buffett-system-flow:${idempotencyKey}`);
    return id ? this.clone(this.runs.get(id)!) : null;
  }

  async getRun(ownerId: string, runId: string): Promise<StoredBuffettWorkflowRun | null> {
    const run = this.runs.get(runId);
    if (!run || run.ownerId !== ownerId || run.workflowId !== "buffett-system-flow") return null;
    return this.clone(run);
  }

  async createRun(command: CreateBuffettRunCommand): Promise<StoredBuffettWorkflowRun> {
    this.createCalls.push(command);
    if (command.state.runId !== command.runId || command.state.revision !== 0) {
      throw new Error("postcondition guard");
    }
    const scoped = `${command.ownerId}:buffett-system-flow:${command.idempotencyKey}`;
    const existingId = this.byIdempotency.get(scoped);
    if (existingId) {
      const existing = this.runs.get(existingId)!;
      if (existing.requestHash !== command.requestHash) {
        throw new BuffettStoreError("IDEMPOTENCY_CONFLICT", "create key already belongs to another request");
      }
      return this.clone(existing);
    }
    const row: StoredBuffettWorkflowRun = {
      id: command.runId,
      ownerId: command.ownerId,
      workflowId: "buffett-system-flow",
      skillId: "investment.buffett-system-flow",
      versionTuple: command.versionTuple,
      inputSchemaVersion: command.inputSchemaVersion,
      idempotencyKey: command.idempotencyKey,
      requestHash: command.requestHash,
      state: command.state,
      revision: 0,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    this.runs.set(row.id, row);
    this.byIdempotency.set(scoped, row.id);
    return this.clone(row);
  }

  async applyTransition(): Promise<never> {
    throw new Error("not used in create integration test");
  }

  async listRuns(): Promise<never[]> {
    throw new Error("not used in create integration test");
  }
}

function twoUuidGenerator(): () => string {
  const candidates = [CANDIDATE_A, CANDIDATE_B];
  let n = 0;
  return () => candidates[n++ % candidates.length];
}

function createBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    idempotencyKey: "route-create-0001",
    inputSchemaVersion: BUFFETT_INPUT_SCHEMA_VERSION,
    subject: { entityId: "CXMT-0001", entityName: "长鑫存储 CXMT", valuationDate: "2026-06-30", currency: "CNY" },
    evidence: [],
    researchObjective: "评估长鑫存储 2026H1 的内在价值区间",
    researchScope: "DRAM 行业格局",
    knownLimitations: [],
    ...overrides,
  };
}

function post(body: unknown): Request {
  return new Request(CREATE_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.BUFFETT_WORKFLOW_ENABLED = "true";
  (assertSkill as ReturnType<typeof vi.fn>).mockResolvedValue({ ...USER });
});
afterEach(() => {
  delete process.env.BUFFETT_WORKFLOW_ENABLED;
});

describe("POST create 路由 → 真实 service：跨候选 UUID 的幂等", () => {
  it("首次 201；不同候选 UUID 的精确重试 200/deduplicated/原始 runId；变更载荷 409", async () => {
    const store = new AdversarialMemoryBuffettStore();
    const deps = { store, newRunId: twoUuidGenerator() };

    const first = await handleBuffettCreate(post(createBody()), deps);
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    expect(firstBody).toMatchObject({ runId: CANDIDATE_A, deduplicated: false, revision: 0 });
    expect(first.headers.get("cache-control")).toBe("private, no-store");

    // 服务端为重试生成了不同的候选 UUID —— 仍必须去重回原始 run。
    const retry = await handleBuffettCreate(post(createBody()), deps);
    expect(retry.status).toBe(200);
    const retryBody = await retry.json();
    expect(retryBody).toMatchObject({ runId: CANDIDATE_A, deduplicated: true, revision: 0 });
    expect(retryBody.state).toEqual(firstBody.state);

    // 只落库一行。
    expect(store.createCalls).toHaveLength(1);
    expect(store.createCalls[0].runId).toBe(CANDIDATE_A);

    // 同 key、客户端语义载荷变化 → 409（候选 UUID 不掩盖真实差异）。
    const conflict = await handleBuffettCreate(
      post(createBody({ researchObjective: "不同的研究目标" })),
      deps,
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "CREATE_IDEMPOTENCY_CONFLICT", retriable: false });
    expect(store.createCalls).toHaveLength(1);
  });

  it("runId / ownerId 注入仍在 400 层被拒绝，永不触库", async () => {
    const store = new AdversarialMemoryBuffettStore();
    const deps = { store, newRunId: twoUuidGenerator() };
    const injected = await handleBuffettCreate(post(createBody({ runId: CANDIDATE_B })), deps);
    expect(injected.status).toBe(400);
    expect(await injected.json()).toMatchObject({ code: "INVALID_REQUEST" });
    const ownerInjected = await handleBuffettCreate(post(createBody({ ownerId: "attacker" })), deps);
    expect(ownerInjected.status).toBe(400);
    expect(store.createCalls).toHaveLength(0);
  });
});
