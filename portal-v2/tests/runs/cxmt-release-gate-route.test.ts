// WP-29：cxmt-double-band@1.0.0 发布后的 durable 门控（compute 路由）。
//  - RUN_PERSISTENCE_ENABLED=true 且 active release 存在 → cxmt 与其它已发布
//    模型一样进入 durable 路径（三项 durable 依赖全部被调用，响应携带 runId）；
//  - flag 关闭（默认）→ 保留 legacy compute 兼容信封：modelVersion=1.0.0
//    （registry 注入），result 与直算逐位一致，durable 依赖零调用；
//  - mocked no-active-release（发布行被撤销的回归场景）→ 门控 fail-closed，
//    回落 legacy compute，绝不调用 durable 依赖、绝不伪造发布版本。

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
// 可控的 no-active-release 模拟：SUPPRESS 期间 cxmt 的 active 发布行缺席
// （registry 的 withVersion 与路由的 durableEligible 都经此模块，故同样生效）。
const { SUPPRESS_CXMT_RELEASE } = vi.hoisted(() => ({ SUPPRESS_CXMT_RELEASE: { value: false } }));
vi.mock("@/lib/engine/versions", async (o) => {
  const a = await o<any>();
  return {
    ...a,
    getActiveRelease: vi.fn((modelId: string) =>
      modelId === "cxmt-double-band" && SUPPRESS_CXMT_RELEASE.value
        ? undefined
        : a.getActiveRelease(modelId)),
  };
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

describe("compute 路由 — cxmt 1.0.0 发布后的 durable 门控", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    SUPPRESS_CXMT_RELEASE.value = false;
    process.env.RUN_PERSISTENCE_ENABLED = "true";
  });
  afterEach(() => {
    delete process.env.RUN_PERSISTENCE_ENABLED;
    SUPPRESS_CXMT_RELEASE.value = false;
  });

  it("发布行已登记（前置断言）：active=1.0.0，registry version=1.0.0", () => {
    expect(getActiveRelease("cxmt-double-band")!.version).toBe("1.0.0");
    expect(getModel("cxmt-double-band")!.version).toBe("1.0.0");
  });

  it("flag=true：cxmt 保留 durable 升级（全部 durable 依赖被调用且返回 runId）", async () => {
    const model = getModel("cxmt-double-band")!;
    (executeDurableRun as ReturnType<typeof vi.fn>).mockResolvedValue({
      runId: "run-cxmt-1", modelId: "cxmt-double-band", modelVersion: "1.0.0",
      createdAt: "2026-08-21T00:00:00.000Z", result: { outputs: {} },
      provenanceStatus: "not_applicable", deduplicated: false,
    });
    const res = await post("cxmt-double-band", initialValues(model.inputs));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { runId?: string; modelVersion?: string };
    expect(json.runId).toBe("run-cxmt-1");
    expect(json.modelVersion).toBe("1.0.0");
    expect(consumeRunRateLimit).toHaveBeenCalledTimes(1);
    expect(serverRunStore).toHaveBeenCalledTimes(1);
    expect(executeDurableRun).toHaveBeenCalledTimes(1);
  });

  it("mocked no-active-release：flag=true 仍走非 durable 路径（门控 fail-closed 回归证明）", async () => {
    SUPPRESS_CXMT_RELEASE.value = true;
    expect(getActiveRelease("cxmt-double-band")).toBeUndefined();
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
    expect(json.result).toEqual(expected);
    expect(json.runId).toBeUndefined();
    expect(json.createdAt).toBeUndefined();
    expect(json.provenanceStatus).toBeUndefined();
    // registry 的 MODELS 版本位在 import 时快照（此时发布行存在），故 legacy
    // 信封仍回显 1.0.0；关键 fail-closed 证明在下方：durable 依赖零调用。
    expect(json.modelVersion).toBe("1.0.0");
    expect(consumeRunRateLimit).not.toHaveBeenCalled();
    expect(serverRunStore).not.toHaveBeenCalled();
    expect(executeDurableRun).not.toHaveBeenCalled();
  });
});

describe("compute 路由 — cxmt legacy 信封兼容（flag 关闭，默认）", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { delete process.env.RUN_PERSISTENCE_ENABLED; });

  it("flag 关闭：modelVersion=1.0.0，result 与直算逐位相等，durable 依赖零调用", async () => {
    const flatDefaults = initialValues(getModel("cxmt-double-band")!.inputs);
    const expected = computeCxmtWorkbench(flatDefaults);
    const res = await post("cxmt-double-band", flatDefaults);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      result: Record<string, unknown>;
      modelVersion: unknown;
      runId?: unknown;
    };
    expect(json.result).toEqual(expected);
    expect(json.modelVersion).toBe("1.0.0");
    expect(json.runId).toBeUndefined();
    expect(consumeRunRateLimit).not.toHaveBeenCalled();
    expect(serverRunStore).not.toHaveBeenCalled();
    expect(executeDurableRun).not.toHaveBeenCalled();
  });
});
