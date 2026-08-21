// WP-2E durable 路由 handoff 契约：无效 handoff 在计算/存储前 400（单一错误，
// 不暴露工作流运行是否存在）；有效 handoff 只经服务端合并进 skill.context；
// 路由从不接受 owner 身份。

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-server", async (original) => {
  const actual = await original<typeof import("@/lib/auth-server")>();
  return { ...actual, assertModelAccess: vi.fn() };
});
vi.mock("@/lib/runs/server", () => ({
  consumeRunRateLimit: vi.fn(async () => true),
  serverRunStore: vi.fn(() => ({ synthetic: true })),
}));
vi.mock("@/lib/runs/service", async (original) => {
  const actual = await original<typeof import("@/lib/runs/service")>();
  return { ...actual, executeDurableRun: vi.fn() };
});

import { assertModelAccess } from "@/lib/auth-server";
import { executeDurableRun } from "@/lib/runs/service";
import { POST } from "@/app/api/models/[modelId]/runs/route";

const PARENT = "30000000-0000-4000-8000-00000000000a";
const CHILD = "30000000-0000-4000-8000-00000000000b";

function request(body: unknown) {
  return new Request("http://x/api/models/valuation-model-core/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/models/[modelId]/runs — Buffett handoff", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RUN_PERSISTENCE_ENABLED = "true";
    (assertModelAccess as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "u1", status: "active", role: "owner", tier: "free" });
    (executeDurableRun as ReturnType<typeof vi.fn>).mockResolvedValue({
      runId: "run-1", modelId: "valuation-model-core", modelVersion: "0.9.0",
      createdAt: "2026-08-21T00:00:00.000Z", result: { outputs: {} },
      provenanceStatus: "not_applicable", deduplicated: false,
    });
  });
  afterEach(() => { delete process.env.RUN_PERSISTENCE_ENABLED; });

  it("有效成对 canonical handoff：合并进 skill.context（成功 CXMT/Core/BLTH 类链接的 API 面）", async () => {
    const res = await POST(request({
      idempotencyKey: "handoff-run-0001",
      inputs: {},
      parentWorkflowRunId: PARENT,
      workflowChildRunId: CHILD,
    }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
    expect(res.status).toBe(201);
    expect(executeDurableRun).toHaveBeenCalledTimes(1);
    const skill = (executeDurableRun as ReturnType<typeof vi.fn>).mock.calls[0][0].skill;
    expect(skill.context).toMatchObject({ parentWorkflowRunId: PARENT, workflowChildRunId: CHILD });
    expect(skill.skillId).toBe("equity.valuation-model-core");
    expect(skill.versionTuple).toMatchObject({ skillVersion: "0.1.0" });
  });

  it.each([
    ["缺 child", { parentWorkflowRunId: PARENT }],
    ["缺 parent", { workflowChildRunId: CHILD }],
    ["非 canonical", { parentWorkflowRunId: PARENT.toUpperCase(), workflowChildRunId: CHILD }],
    ["非 UUID", { parentWorkflowRunId: "nope", workflowChildRunId: CHILD }],
    ["context 携带保留键", { context: { parentWorkflowRunId: PARENT, workflowChildRunId: CHILD } }],
  ])("无效 handoff（%s）在计算/存储前 400，错误单一且不暴露存在性", async (_name, extra) => {
    const res = await POST(request({
      idempotencyKey: "handoff-run-0002",
      inputs: {},
      ...extra,
    }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toMatchObject({ code: "HANDOFF_INVALID", retriable: false });
    expect(JSON.stringify(body)).not.toMatch(/workflow_runs|buffett|exist|owner/i);
    expect(executeDurableRun).not.toHaveBeenCalled();
  });

  it("跨 owner 探测（他人 workflow id）与不存在的 id 在 API 层不可区分：同为有效形态，DB 层 fail-closed", async () => {
    // API 层只做形态校验（两者都会到达 executeDurableRun —— 授权/存在性校验在
    // 迁移 0016 触发器的 owner-scoped 查询中，单一 generic 错误）。
    const otherOwner = "50000000-0000-4000-8000-0000000000aa";
    for (const parent of [otherOwner, "60000000-0000-4000-8000-0000000000bb"]) {
      const res = await POST(request({
        idempotencyKey: `handoff-run-${parent.slice(0, 8)}`,
        inputs: {},
        parentWorkflowRunId: parent,
        workflowChildRunId: CHILD,
      }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
      expect(res.status).toBe(201);
    }
    expect(executeDurableRun).toHaveBeenCalledTimes(2);
  });

  it("无 handoff：旧行为不变（skill.context 不含保留键）", async () => {
    const res = await POST(request({ idempotencyKey: "handoff-run-0003", inputs: {} }) as never, {
      params: Promise.resolve({ modelId: "valuation-model-core" }),
    });
    expect(res.status).toBe(201);
    const skill = (executeDurableRun as ReturnType<typeof vi.fn>).mock.calls[0][0].skill;
    expect(skill.context).not.toHaveProperty("parentWorkflowRunId");
    expect(skill.context).not.toHaveProperty("workflowChildRunId");
  });

  it("owner 身份字段绝不进入 skill.metadata（user_id 只来自 assertModelAccess）", async () => {
    await POST(request({
      idempotencyKey: "handoff-run-0004",
      inputs: {},
      userId: "attacker-user-id",
      parentWorkflowRunId: PARENT,
      workflowChildRunId: CHILD,
    }) as never, { params: Promise.resolve({ modelId: "valuation-model-core" }) });
    const call = (executeDurableRun as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call.userId).toBe("u1");
    expect(JSON.stringify(call.skill)).not.toMatch(/attacker-user-id/);
  });
});
