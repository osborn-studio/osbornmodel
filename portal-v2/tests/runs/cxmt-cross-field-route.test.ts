// WP-27 复审修复：非持久化 compute 路由的 cxmt fail-closed 边界（422）。
//  - 未知 key（含跨模型数据）在进入模型 compute 之前被 422 拒绝（对齐 durable prepareRun）；
//  - 路径本地 WACC>g 与 shares>0 跨字段约束 → 稳定 typed 422 code；
//  - 引擎/适配器校验错误映射 422，不是 500；
//  - 默认输入 200 复现黄金锚点，BLTH 行为不变。

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return { ...a, assertModelAccess: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })) };
});

import { POST } from "@/app/api/models/[modelId]/compute/route";
import { initialValues } from "@/lib/models/workbench/logic";
import { getModel } from "@/lib/engine/registry";

function post(modelId: string, inputs: Record<string, unknown>) {
  const req = new Request(`http://x/api/models/${modelId}/compute`, {
    method: "POST",
    body: JSON.stringify({ inputs }),
  });
  return POST(req as never, { params: Promise.resolve({ modelId }) });
}

function cxmtDefaults(): Record<string, number | string> {
  return initialValues(getModel("cxmt-double-band")!.inputs);
}

describe("compute 路由 — cxmt fail-closed 边界（422）", () => {
  beforeEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);
  afterEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);

  it("未知 key → 422 INPUT_INVALID（进入模型 compute 之前拒绝，对齐 prepareRun）", async () => {
    const res = await post("cxmt-double-band", { ...cxmtDefaults(), wacc: 0.09, "equity.blth-dcf": { per_share: 999 } });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("INPUT_INVALID");
    expect(json.details?.join("; ")).toContain("wacc: 未知字段");
    expect(json.details?.join("; ")).toContain("equity.blth-dcf: 未知字段");
  });

  it("cycle WACC ≤ g → 422 typed WACC_NOT_GREATER_THAN_G", async () => {
    const res = await post("cxmt-double-band", { ...cxmtDefaults(), cycle_wacc: 0.08, cycle_g: 0.09 });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("WACC_NOT_GREATER_THAN_G");
    expect(json.details?.join("; ")).toContain("cycle_wacc");
  });

  it("paradigm WACC ≤ g → 422 typed WACC_NOT_GREATER_THAN_G（路径本地规则）", async () => {
    const res = await post("cxmt-double-band", { ...cxmtDefaults(), paradigm_wacc: 0.05, paradigm_g: 0.05 });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string };
    expect(json.code).toBe("WACC_NOT_GREATER_THAN_G");
  });

  it("shares ≤ 0 → 422 稳定 code SHARES_NOT_POSITIVE（跨字段分发拥有关系）", async () => {
    const res = await post("cxmt-double-band", { ...cxmtDefaults(), shared_shares: 0 });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("SHARES_NOT_POSITIVE");
    expect(json.details?.join("; ")).toContain("shared_shares");
  });

  it("shares < 0 → 同一稳定 code SHARES_NOT_POSITIVE（含负数）", async () => {
    const res = await post("cxmt-double-band", { ...cxmtDefaults(), shared_shares: -3 });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string };
    expect(json.code).toBe("SHARES_NOT_POSITIVE");
  });

  it("适配器拒绝的错误类型（字符串数值）→ 422 而非 500", async () => {
    const res = await post("cxmt-double-band", { ...cxmtDefaults(), cycle_wacc: "not-a-number" });
    expect(res.status).toBe(422);
  });

  it("inputs 非对象 → 422", async () => {
    const req = new Request("http://x/api/models/cxmt-double-band/compute", {
      method: "POST",
      body: JSON.stringify({ inputs: [1, 2, 3] }),
    });
    const res = await POST(req as never, { params: Promise.resolve({ modelId: "cxmt-double-band" }) });
    expect(res.status).toBe(422);
  });

  it("默认输入 200：黄金锚点 + sources/workbenchContext 随结果返回", async () => {
    const res = await post("cxmt-double-band", cxmtDefaults());
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      result: {
        outputs: { cyclePerShare: number; paradigmPerShare: number };
        sources?: unknown[];
        workbenchContext?: { effectiveInput: { currentPrice: number } };
      };
    };
    expect(json.result.outputs.cyclePerShare).toBeCloseTo(18.8925200630516, 12);
    expect(json.result.outputs.paradigmPerShare).toBeCloseTo(24.2112032700109, 12);
    expect(json.result.sources).toHaveLength(2);
    expect(json.result.workbenchContext?.effectiveInput.currentPrice).toBeCloseTo(52.95, 12);
  });

  it("BLTH 行为不变：默认输入 200 黄金每股值", async () => {
    const res = await post("blth-dcf", {});
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { outputs: { per_share: number } } };
    expect(json.result.outputs.per_share).toBeCloseTo(57.212, 3);
  });
});

function postRaw(modelId: string, body: Record<string, unknown>) {
  const req = new Request(`http://x/api/models/${modelId}/compute`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return POST(req as never, { params: Promise.resolve({ modelId }) });
}

describe("compute 路由 — legacy envelope 兼容（Blocker 6）", () => {
  beforeEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);
  afterEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);

  it("BLTH 平铺 payload + idempotencyKey/dataSnapshots → 剥离 envelope 后正常计算", async () => {
    const res = await postRaw("blth-dcf", {
      wacc: 0.1, g: 0.03, shares: 4.13,
      idempotencyKey: "legacy-flat-0001", dataSnapshots: [],
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { outputs: { per_share: number } } };
    expect(json.result.outputs.per_share).toBeCloseTo(57.212, 3);
  });

  it("Core 平铺 payload + idempotencyKey/dataSnapshots/context/parentRunId → 正常计算", async () => {
    const res = await postRaw("valuation-model-core", {
      idempotencyKey: "legacy-flat-0002", dataSnapshots: [],
      context: { entityId: "valuation-model-core" }, parentRunId: null,
      wacc: 0.1,
    });
    expect(res.status).toBe(200);
  });

  it("嵌套 payload.inputs → 只校验该对象（envelope key 不进入模型输入）", async () => {
    const res = await postRaw("blth-dcf", {
      inputs: { wacc: 0.1, g: 0.03, shares: 4.13 },
      idempotencyKey: "legacy-nested-0003",
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { outputs: { per_share: number } } };
    expect(json.result.outputs.per_share).toBeCloseTo(57.212, 3);
  });

  it("真正未知的模型 key 仍然 422（envelope 剥离不放松 fail-closed）", async () => {
    const res = await postRaw("blth-dcf", {
      wacc: 0.1, g: 0.03, shares: 4.13,
      idempotencyKey: "legacy-flat-0004", mystery_key: 1,
    });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("INPUT_INVALID");
    expect(json.details?.join("; ")).toContain("mystery_key: 未知字段");
  });

  it("cxmt 平铺 payload + envelope key → 预发布模型同样兼容（锚点不变）", async () => {
    const res = await postRaw("cxmt-double-band", {
      ...cxmtDefaults(), idempotencyKey: "legacy-flat-0005", dataSnapshots: [],
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { outputs: { cyclePerShare: number } } };
    expect(json.result.outputs.cyclePerShare).toBeCloseTo(18.8925200630516, 12);
  });
});
