import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// 放行鉴权，专注验证 compute 响应形状（AC-04）。
vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return {
    ...a,
    assertEntitled: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })),
    assertModelAccess: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })),
  };
});
vi.mock("@/lib/runs/server", () => ({
  consumeRunRateLimit: vi.fn(async () => true),
  serverRunStore: vi.fn(() => ({ synthetic: true })),
}));
vi.mock("@/lib/runs/service", async (o) => {
  const actual = await o<any>();
  return { ...actual, executeDurableRun: vi.fn() };
});

import { POST } from "@/app/api/models/[modelId]/compute/route";
import { MODELS, getModel } from "@/lib/engine/registry";
import { validateInputs } from "@/lib/engine/validate";
import { executeDurableRun } from "@/lib/runs/service";
import { consumeRunRateLimit } from "@/lib/runs/server";

// WP-27：预发布模型（registry 已接入、发布行未登记）不参与「modelVersion=
// 活跃版本」断言——其显式契约见下方 cxmt 专项用例（modelVersion=null）。
const IDS = Object.keys(MODELS).filter((id) => getModel(id)!.version);

function post(modelId: string, inputs: Record<string, unknown>) {
  const req = new Request(`http://x/api/models/${modelId}/compute`, {
    method: "POST",
    body: JSON.stringify({ inputs }),
  });
  return POST(req as any, { params: Promise.resolve({ modelId }) });
}

describe("AC-04 compute response — modelVersion 附加，result 字节不变", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (consumeRunRateLimit as any).mockResolvedValue(true);
  });
  afterEach(() => { delete process.env.RUN_PERSISTENCE_ENABLED; });

  for (const id of IDS) {
    it(`${id}: 顶层键恰为 {result, modelVersion}，modelVersion=活跃版本`, async () => {
      const res = await post(id, {});
      expect(res.status).toBe(200);
      const json = (await res.json()) as { result: unknown; modelVersion: string | null };
      expect(Object.keys(json).sort()).toEqual(["modelVersion", "result"]);
      expect(json.modelVersion).toBe(getModel(id)!.version);
    });

    it(`${id}: result 与直算引擎输出逐字节一致（附加字段未扰动 result）`, async () => {
      const model = getModel(id)!;
      const v = validateInputs(model, {});
      expect(v.ok).toBe(true);
      const direct = model.compute((v as { ok: true; data: any }).data);
      // 路由旧行为 = Response.json({ result })，即 direct 的 JSON 往返字节。
      // 与之比对证明新增 modelVersion 未改变 `result` 的字节内容。
      const expected = JSON.parse(JSON.stringify(direct));

      const res = await post(id, {});
      const json = (await res.json()) as { result: unknown };
      expect(json.result).toEqual(expected);
    });
  }

  it("income-hold: result 快照锁定字节（AC-04 证据）", async () => {
    const res = await post("income-hold", {});
    const json = (await res.json()) as { result: unknown };
    expect(json.result).toMatchSnapshot();
  });

  it("cxmt-double-band（预发布）：modelVersion 显式 null，result 与直算逐字节一致且复现锚点", async () => {
    // WP-27：发布行未登记 → 版本元数据缺席显式为 null（不伪造）；
    // compute 路由（非持久化）照常可用，适配器默认值复现黄金锚点。
    const res = await post("cxmt-double-band", {});
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { outputs: Record<string, number> }; modelVersion: string | null };
    expect(json.modelVersion).toBeNull();
    expect(json.result.outputs.cyclePerShare).toBeCloseTo(18.8925200630516, 12);
    expect(json.result.outputs.paradigmPerShare).toBeCloseTo(24.2112032700109, 12);
    const model = getModel("cxmt-double-band")!;
    const v = validateInputs(model, {});
    expect(v.ok).toBe(true);
    const direct = model.compute((v as { ok: true; data: any }).data);
    expect(json.result).toEqual(JSON.parse(JSON.stringify(direct)));
  });

  it("feature enabled: legacy compute becomes a fail-closed durable-run adapter", async () => {
    process.env.RUN_PERSISTENCE_ENABLED = "true";
    (executeDurableRun as ReturnType<typeof vi.fn>).mockResolvedValue({
      runId: "run-1",
      modelId: "income-hold",
      modelVersion: "0.9.0",
      createdAt: "2026-08-02T00:00:00.000Z",
      result: { outputs: { levered_irr: 0.2 } },
      provenanceStatus: "not_applicable",
      deduplicated: false,
    });
    const res = await post("income-hold", {});
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toMatchObject({
      result: { outputs: { levered_irr: 0.2 } },
      modelVersion: "0.9.0",
      runId: "run-1",
      createdAt: "2026-08-02T00:00:00.000Z",
      provenanceStatus: "not_applicable",
    });
    expect(executeDurableRun).toHaveBeenCalledWith(expect.objectContaining({
      userId: "u1",
      model: expect.objectContaining({ id: "income-hold" }),
      idempotencyKey: expect.stringMatching(/^legacy:/),
    }));
  });

  it("feature enabled: legacy adapter is denied before compute when rate-limited", async () => {
    process.env.RUN_PERSISTENCE_ENABLED = "true";
    (consumeRunRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    const res = await post("income-hold", {});
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: "RATE_LIMITED", retriable: true });
    expect(executeDurableRun).not.toHaveBeenCalled();
  });
});
