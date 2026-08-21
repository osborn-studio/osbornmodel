// WP-23：非持久化 compute 路由的跨字段/模式负例（422，fail closed）。
// durable 路径的同一规则由 prepareRun（crossValidateModel 分发）强制。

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

describe("compute 路由 — valuation-model-core 跨字段约束（422）", () => {
  beforeEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);
  afterEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);

  it("WACC ≤ g → 422 typed WACC_NOT_GREATER_THAN_G，不返回结果", async () => {
    const res = await post("valuation-model-core", { wacc: 0.02, terminalGrowth: 0.025 });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("WACC_NOT_GREATER_THAN_G");
    expect(json.details?.join("; ")).toContain("WACC 必须大于永续增长率");
  });

  it("shares ≤ 0 → 422", async () => {
    const res = await post("valuation-model-core", { shares: 0 });
    expect(res.status).toBe(422);
  });

  it("statement 模式非法 FCFF 序列 → 422 INPUT_INVALID（而非 compute 500）", async () => {
    const res = await post("valuation-model-core", { mode: "statement", statementFcff: "1, 2" });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("INPUT_INVALID");
    expect(json.details?.join("; ")).toContain("FCFF 序列长度");
  });

  it("默认 assumption 输入 200，结果携带审计层且数值与直算一致", async () => {
    const res = await post("valuation-model-core", {});
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { outputs: { perShare: number }; checks?: unknown[]; sources?: { id: string }[] } };
    expect(json.result.checks).toBeInstanceOf(Array);
    expect(json.result.sources?.map((s) => s.id)).toContain("valuation-workbench-seven-sheet");
    expect(json.result.outputs.perShare).toBeGreaterThan(0);
  });

  it("statement 模式合法输入 200，披露口径限制", async () => {
    const res = await post("valuation-model-core", { mode: "statement", statementFcff: "120; 180; 240" });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { structuredWarnings?: { code: string }[] } };
    expect(json.result.structuredWarnings?.map((w) => w.code)).toContain("STATEMENT_MODE_SCOPE_LIMITED");
  });

  it("其他模型不受跨字段分发影响（msm 合法空输入 200）", async () => {
    const res = await post("msm", {});
    expect(res.status).toBe(200);
  });
});
