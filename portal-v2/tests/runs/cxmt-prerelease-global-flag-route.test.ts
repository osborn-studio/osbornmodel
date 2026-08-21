// WP-27 final（Blocker 1）+ acceptance：全局 flag 打开时预发布模型的 compute 行为。
//  - RUN_PERSISTENCE_ENABLED=true 且 cxmt-double-band 无活动发布行 → 走已验证
//    非 durable 计算路径成功：整个 route result 与
//    computeCxmtWorkbench(default flat inputs) 深度相等（全 IEEE-754 位隐式
//    断言，不用 toBeCloseTo/取整 fixture）、无 runId、不声称发布版本、
//    durable 依赖（consumeRunRateLimit / serverRunStore / executeDurableRun）
//    一次都不被调用；
//  - 已发布模型（valuation-model-core / blth-dcf）在 flag 打开时保留 durable
//    升级行为（三项 durable 依赖全部被调用，响应携带 runId）。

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
import { consumeRunRateLimit, serverRunStore } from "@/lib/runs/server";
import { POST } from "@/app/api/models/[modelId]/compute/route";
import { initialValues } from "@/lib/models/workbench/logic";
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";
import { computeCxmtWorkbench } from "@/lib/engine/models/cxmt-double-band/model";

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

  it("cxmt：route result 与 computeCxmtWorkbench(default flat inputs) 深度相等（全 IEEE-754 位）", async () => {
    const flatDefaults = initialValues(getModel("cxmt-double-band")!.inputs);
    const expected = computeCxmtWorkbench(flatDefaults);
    const res = await post("cxmt-double-band", flatDefaults);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      result: Record<string, unknown>;
      modelVersion: unknown;
      runId?: unknown;
      createdAt?: unknown;
      provenanceStatus?: unknown;
    };
    // 深度相等：整个 result（含全部嵌套 outputs/cashflow/checks/audit 回显）
    // 逐字段、逐 IEEE-754 位与直接引擎调用一致——不使用容差比较。
    expect(json.result).toEqual(expected);
    // 预发布不声称 durable 运行或发布版本。
    expect(json.runId).toBeUndefined();
    expect(json.createdAt).toBeUndefined();
    expect(json.provenanceStatus).toBeUndefined();
    expect(json.modelVersion).toBeNull(); // registry 未登记发布行 → version 缺席
  });

  it("cxmt：三项 durable 依赖零调用（rate limit / run store / durable service）", async () => {
    const flatDefaults = initialValues(getModel("cxmt-double-band")!.inputs);
    await post("cxmt-double-band", flatDefaults);
    expect(consumeRunRateLimit).not.toHaveBeenCalled();
    expect(serverRunStore).not.toHaveBeenCalled();
    expect(executeDurableRun).not.toHaveBeenCalled();
  });

  it("已发布 core：flag=true 保留 durable 升级（全部 durable 依赖被调用且返回 runId）", async () => {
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
    expect(consumeRunRateLimit).toHaveBeenCalledTimes(1);
    expect(serverRunStore).toHaveBeenCalledTimes(1);
    expect(executeDurableRun).toHaveBeenCalledTimes(1);
  });

  it("已发布 blth：flag=true 保留 durable 升级（全部 durable 依赖被调用）", async () => {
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
    expect(consumeRunRateLimit).toHaveBeenCalledTimes(1);
    expect(serverRunStore).toHaveBeenCalledTimes(1);
    expect(executeDurableRun).toHaveBeenCalledTimes(1);
  });
});
