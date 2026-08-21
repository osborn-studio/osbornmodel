// WP-27 final（Blocker 1）：全局 flag 打开时预发布模型的 compute 行为。
//  - RUN_PERSISTENCE_ENABLED=true 且 cxmt-double-band 无活动发布行 → 走已验证
//    非 durable 计算路径成功：黄金锚点逐位返回、无 runId、绝不调用 durable
//    store/service（executeDurableRun 一次都不被调）；
//  - 已发布模型（valuation-model-core / blth-dcf）在 flag 打开时保留 durable
//    升级行为（executeDurableRun 被调用，响应携带 runId）。

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return { ...a, assertModelAccess: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })) };
});
vi.mock("@/lib/runs/server", () => ({
  consumeRunRateLimit: vi.fn(async () => true),
  serverRunStore: vi.fn(() => ({ synthetic: true })),
}));
vi.mock("@/lib/runs/service", async (o) => {
  const a = await o<any>();
  return { ...a, executeDurableRun: vi.fn() };
});

import { executeDurableRun } from "@/lib/runs/service";
import { POST } from "@/app/api/models/[modelId]/compute/route";
import { initialValues } from "@/lib/models/workbench/logic";
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";

function post(modelId: string, inputs: Record<string, unknown>) {
  const req = new Request(`http://x/api/models/${modelId}/compute`, {
    method: "POST",
    body: JSON.stringify({ inputs }),
  });
  return POST(req as never, { params: Promise.resolve({ modelId }) });
}

describe("compute 路由 — 全局 flag 打开时的预发布 durable 门控", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RUN_PERSISTENCE_ENABLED = "true";
  });
  afterEach(() => { delete process.env.RUN_PERSISTENCE_ENABLED; });

  it("cxmt 无活动发布行：flag=true 仍走非 durable 路径（前置断言）", () => {
    expect(getActiveRelease("cxmt-double-band")).toBeUndefined();
    expect(getModel("cxmt-double-band")!.version).toBeUndefined();
  });

  it("cxmt：黄金锚点逐位返回、无 runId、durable service 零调用", async () => {
    const res = await post("cxmt-double-band", initialValues(getModel("cxmt-double-band")!.inputs));
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      result: { outputs: { cyclePerShare: number; paradigmPerShare: number } };
      modelVersion: unknown;
      runId?: unknown;
      createdAt?: unknown;
      provenanceStatus?: unknown;
    };
    expect(json.result.outputs.cyclePerShare).toBeCloseTo(18.8925200630516, 12);
    expect(json.result.outputs.paradigmPerShare).toBeCloseTo(24.2112032700109, 12);
    expect(json.runId).toBeUndefined();
    expect(json.createdAt).toBeUndefined();
    expect(json.provenanceStatus).toBeUndefined();
    expect(executeDurableRun).not.toHaveBeenCalled();
  });

  it("已发布 core：flag=true 保留 durable 升级（executeDurableRun 被调用且返回 runId）", async () => {
    const core = getModel("valuation-model-core")!;
    const release = getActiveRelease("valuation-model-core");
    expect(release).toBeDefined();
    expect(core.version).toBe(release!.version);
    (executeDurableRun as ReturnType<typeof vi.fn>).mockResolvedValue({
      runId: "run-core-1", modelId: "valuation-model-core", modelVersion: release!.version,
      createdAt: "2026-08-21T00:00:00.000Z", result: { outputs: {} },
      provenanceStatus: "not_applicable", deduplicated: false,
    });
    const res = await post("valuation-model-core", initialValues(core.inputs));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { runId?: string };
    expect(json.runId).toBe("run-core-1");
    expect(executeDurableRun).toHaveBeenCalledTimes(1);
  });

  it("已发布 blth：flag=true 保留 durable 升级", async () => {
    const blth = getModel("blth-dcf")!;
    const release = getActiveRelease("blth-dcf");
    expect(blth.version).toBe(release!.version);
    (executeDurableRun as ReturnType<typeof vi.fn>).mockResolvedValue({
      runId: "run-blth-1", modelId: "blth-dcf", modelVersion: release!.version,
      createdAt: "2026-08-21T00:00:00.000Z", result: { outputs: {} },
      provenanceStatus: "not_applicable", deduplicated: false,
    });
    const res = await post("blth-dcf", {});
    expect(res.status).toBe(200);
    const json = (await res.json()) as { runId?: string };
    expect(json.runId).toBe("run-blth-1");
    expect(executeDurableRun).toHaveBeenCalledTimes(1);
  });
});
