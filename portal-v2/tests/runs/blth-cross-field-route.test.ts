// WP-28/WP-2A：非持久化 compute 路由的跨字段负例（422，fail closed）。
// durable 路径的同一规则由 tests/blth-dcf.hardening.test.ts 的 prepareRun 断言覆盖。

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return { ...a, assertModelAccess: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })) };
});

import { POST } from "@/app/api/models/[modelId]/compute/route";

function post(modelId: string, inputs: Record<string, unknown>) {
  const req = new Request(`http://x/api/models/${modelId}/compute`, {
    method: "POST",
    body: JSON.stringify({ inputs }),
  });
  return POST(req as never, { params: Promise.resolve({ modelId }) });
}

describe("compute 路由 — blth 跨字段约束（422）", () => {
  beforeEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);
  afterEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);

  it("BL-N-001: WACC ≤ g → 422 typed WACC_NOT_GREATER_THAN_G（Fix-5），不返回结果", async () => {
    const res = await post("blth-dcf", { wacc: 0.08, g: 0.09 });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("WACC_NOT_GREATER_THAN_G");
    expect(json.details?.join("; ")).toContain("WACC 必须大于永续增长率");
  });

  it("BL-N-003: shares ≤ 0 → 422（单字段 min 先拦；typed SHARES_NOT_POSITIVE 见 hardening 套件）", async () => {
    const res = await post("blth-dcf", { shares: 0 });
    expect(res.status).toBe(422);
  });

  it("BL-N-002: 概率 > 1 → 422（单字段边界）", async () => {
    const res = await post("blth-dcf", { cn_nsclc_ceiling: 1.5 });
    expect(res.status).toBe(422);
  });

  it("默认输入仍然 200，黄金每股值不漂移", async () => {
    const res = await post("blth-dcf", {});
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { outputs: { per_share: number } } };
    expect(json.result.outputs.per_share).toBeCloseTo(57.212, 3);
  });

  it("其他模型不受跨字段分发影响（msm 合法空输入 200）", async () => {
    const res = await post("msm", {});
    expect(res.status).toBe(200);
  });
});
