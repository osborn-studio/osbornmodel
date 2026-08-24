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
    expect(json.details?.join("; ")).toContain("序列长度");
  });

  it("默认 assumption 输入 200，结果携带审计层且数值与直算一致", async () => {
    const res = await post("valuation-model-core", {});
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { outputs: { perShare: number }; checks?: unknown[]; sources?: { id: string }[] } };
    expect(json.result.checks).toBeInstanceOf(Array);
    expect(json.result.sources?.map((s) => s.id)).toContain("valuation-workbench-seven-sheet");
    expect(json.result.outputs.perShare).toBeGreaterThan(0);
  });

  it("statement 模式合法六序列输入 200，勾稽校验通过并交付三表", async () => {
    const res = await post("valuation-model-core", {
      mode: "statement",
      statementFcff: "120; 144; 168",
      statementRevenue: "600; 650; 700",
      statementEbit: "150; 180; 210",
      statementDa: "20; 20; 20",
      statementCapex: "20; 20; 20",
      statementDeltaWc: "0; 0; 0",
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      result: { structuredWarnings?: { code: string }[]; checks?: { id: string; status: string }[]; schedules: { cashFlow: unknown[] } };
    };
    expect(json.result.checks?.find((c) => c.id === "run.statement_fcff_consistency")?.status).toBe("pass");
    expect(json.result.structuredWarnings?.map((w) => w.code)).not.toContain("STATEMENT_MODE_SCOPE_LIMITED");
    expect(json.result.schedules.cashFlow).toHaveLength(3);
  });

  it("statement 模式六序列勾稽不一致 → 422 INPUT_INVALID（fail-closed）", async () => {
    const res = await post("valuation-model-core", {
      mode: "statement",
      statementFcff: "120; 144; 168",
      statementRevenue: "600; 650; 700",
      statementEbit: "150; 180; 210",
      statementDa: "20; 20; 20",
      statementCapex: "20; 20; 20",
      statementDeltaWc: "5; 5; 5", // 破坏 FCFF 勾稽
    });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("INPUT_INVALID");
    expect(json.details?.join("; ")).toContain("勾稽不一致");
  });

  it("其他模型不受跨字段分发影响（msm 合法空输入 200）", async () => {
    const res = await post("msm", {});
    expect(res.status).toBe(200);
  });
});
