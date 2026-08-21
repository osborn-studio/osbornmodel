// WP-27 acceptance — legacy envelope 平铺兼容（完整 key 集）：
//  - 平铺 body 中所有已支持的运行元数据 key（idempotencyKey / dataSnapshots /
//    context / parentRunId / skillId / runtimeKind / versionTuple /
//    workflowRevision / checks / warnings / sourceReferences）在未知 key
//    检查之前剥离，BLTH 与 Core 的真实输入照常计算且结果不变；
//  - 真正未知的 key 仍然 422；
//  - 这些 key 出现在嵌套 inputs 内不被接受（422）。

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/auth-server", async (o) => {
  const a = await o<any>();
  return { ...a, assertModelAccess: vi.fn(async () => ({ id: "u1", tier: "pro", role: "user" })) };
});

import { POST } from "@/app/api/models/[modelId]/compute/route";
import { initialValues } from "@/lib/models/workbench/logic";
import { getModel } from "@/lib/engine/registry";

/** 平铺 body：输入字段与 envelope key 同层（legacy 客户端形态）。 */
function postFlat(modelId: string, body: Record<string, unknown>) {
  const req = new Request(`http://x/api/models/${modelId}/compute`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return POST(req as never, { params: Promise.resolve({ modelId }) });
}

const ENVELOPE_PAYLOAD: Record<string, unknown> = {
  idempotencyKey: "legacy-flat-0001",
  dataSnapshots: [],
  context: { entityId: "blth", currency: "CNY" },
  parentRunId: null,
  skillId: "equity.blth-dcf",
  runtimeKind: "model",
  versionTuple: { skillVersion: "0.1.0" },
  workflowRevision: 3,
  checks: [{ id: "c1", status: "pass" }],
  warnings: [],
  sourceReferences: [{ id: "s1", checksum: "sha256:" + "0".repeat(64) }],
};

describe("compute 路由 — legacy 平铺 envelope 完整 key 集兼容", () => {
  beforeEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);
  afterEach(() => delete process.env.RUN_PERSISTENCE_ENABLED);

  it("BLTH：平铺 envelope key 全集被剥离，真实输入计算结果与干净请求完全一致", async () => {
    const inputs = initialValues(getModel("blth-dcf")!.inputs);
    const clean = await postFlat("blth-dcf", { inputs });
    expect(clean.status).toBe(200);
    const cleanJson = (await clean.json()) as { result: unknown };
    const legacy = await postFlat("blth-dcf", { ...inputs, ...ENVELOPE_PAYLOAD });
    expect(legacy.status).toBe(200);
    const legacyJson = (await legacy.json()) as { result: unknown };
    expect(legacyJson.result).toEqual(cleanJson.result);
  });

  it("Core：平铺 envelope key 全集被剥离，真实输入计算结果与干净请求完全一致", async () => {
    const inputs = initialValues(getModel("valuation-model-core")!.inputs);
    const clean = await postFlat("valuation-model-core", { inputs });
    expect(clean.status).toBe(200);
    const cleanJson = (await clean.json()) as { result: unknown };
    const legacy = await postFlat("valuation-model-core", { ...inputs, ...ENVELOPE_PAYLOAD });
    expect(legacy.status).toBe(200);
    const legacyJson = (await legacy.json()) as { result: unknown };
    expect(legacyJson.result).toEqual(cleanJson.result);
  });

  it("BLTH：部分 envelope key（如仅 checks/warnings/sourceReferences）同样剥离成功", async () => {
    const inputs = initialValues(getModel("blth-dcf")!.inputs);
    const res = await postFlat("blth-dcf", {
      ...inputs,
      checks: [],
      warnings: [{ code: "W", message: "m" }],
      sourceReferences: [],
    });
    expect(res.status).toBe(200);
  });

  it("真正未知的平铺 key 仍然 422（不被 envelope 剥离误吞）", async () => {
    const inputs = initialValues(getModel("blth-dcf")!.inputs);
    const res = await postFlat("blth-dcf", { ...inputs, totallyUnknownKey: 1 });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("INPUT_INVALID");
    expect(json.details?.join("; ")).toContain("totallyUnknownKey");
  });

  it("envelope key 出现在嵌套 inputs 内不被接受（422）", async () => {
    const inputs = initialValues(getModel("blth-dcf")!.inputs);
    const res = await postFlat("blth-dcf", {
      inputs: { ...inputs, skillId: "equity.blth-dcf", sourceReferences: [] },
    });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code?: string; details?: string[] };
    expect(json.code).toBe("INPUT_INVALID");
    expect(json.details?.join("; ")).toContain("skillId");
    expect(json.details?.join("; ")).toContain("sourceReferences");
  });
});
