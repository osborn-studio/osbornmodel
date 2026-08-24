import { describe, expect, it } from "vitest";
import { MODELS } from "@/lib/engine/registry";
import {
  BUFFETT_WORKFLOW_VERSION,
  computeBuffettReleaseDigest,
} from "@/lib/workflows/buffett-system-flow/definition";
import {
  BUFFETT_SYSTEM_FLOW_SKILL_ID,
  PLAYGROUNDS,
  getPlayground,
  listPlaygrounds,
  resolveModel,
  validatePlaygroundRegistry,
  type PlaygroundDefinition,
} from "@/lib/playground/registry";

const SKILL_IDS = [
  "investment.buffett-system-flow",
  "equity.valuation-model-core",
  "equity.cxmt-double-band",
  "equity.blth-dcf",
];

describe("WP-10 playground registry", () => {
  it("registers exactly the four atomic skills", () => {
    expect(listPlaygrounds().map((d) => d.skillId).sort()).toEqual([...SKILL_IDS].sort());
  });

  it("keeps skillIds, routes, modelIds and workflowIds globally unique", () => {
    expect(validatePlaygroundRegistry(PLAYGROUNDS)).toEqual([]);
  });

  it("rejects duplicate skillId (negative)", () => {
    const dup: PlaygroundDefinition[] = [
      ...PLAYGROUNDS,
      { ...PLAYGROUNDS[3], route: "/models/blth-dcf-2", modelId: "blth-dcf-2" } as unknown as PlaygroundDefinition,
    ];
    const errors = validatePlaygroundRegistry(dup);
    expect(errors.some((e) => e.includes("duplicate playground skillId"))).toBe(true);
  });

  it("rejects duplicate route (negative)", () => {
    const dup: PlaygroundDefinition[] = [
      ...PLAYGROUNDS,
      { ...PLAYGROUNDS[3], skillId: "equity.blth-dcf-2", modelId: "blth-dcf-2" } as unknown as PlaygroundDefinition,
    ];
    expect(validatePlaygroundRegistry(dup).some((e) => e.includes("route"))).toBe(true);
  });

  it("rejects duplicate modelId (negative)", () => {
    const dup: PlaygroundDefinition[] = [
      ...PLAYGROUNDS,
      { ...PLAYGROUNDS[3], skillId: "equity.blth-dcf-2", route: "/models/blth-dcf-2" } as unknown as PlaygroundDefinition,
    ];
    expect(validatePlaygroundRegistry(dup).some((e) => e.includes("modelId"))).toBe(true);
  });

  it("Buffett Flow is a workflow playground with workflowId, never a model", () => {
    const buffett = getPlayground(BUFFETT_SYSTEM_FLOW_SKILL_ID)!;
    expect(buffett.kind).toBe("workflow");
    expect(buffett).toHaveProperty("workflowId", "buffett-system-flow");
    expect(buffett).not.toHaveProperty("modelId");
    expect(resolveModel(buffett)).toBeUndefined();
  });

  it("Buffett Flow never appears in the deterministic model registry", () => {
    expect(Object.keys(MODELS)).not.toContain("buffett-system-flow");
    for (const def of listPlaygrounds()) {
      if (def.kind === "workflow") expect(MODELS[def.skillId]).toBeUndefined();
    }
  });

  it("Buffett Flow registers the accepted BUFFETT_WORKFLOW_VERSION (0.1.0 + canonical digest)", () => {
    const buffett = getPlayground(BUFFETT_SYSTEM_FLOW_SKILL_ID)!;
    expect(buffett.version.skillVersion).toBe("0.1.0");
    expect(buffett.version.engineVersion).toBe("0.1.0");
    expect(buffett.version.inputSchemaVersion).toBe("1.0.0");
    expect(buffett.version.outputSchemaVersion).toBe("1.0.0");
    // 占位 0.0.0/空 digest 已消除：digest 为规范清单的确定性 sha256 且可独立重算。
    expect(buffett.version.releaseDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(buffett.version).toEqual(BUFFETT_WORKFLOW_VERSION);
    expect(buffett.version.releaseDigest).toBe(computeBuffettReleaseDigest());
  });

  it("existing /models/blth-dcf route and model id are preserved unchanged", () => {
    const blth = getPlayground("equity.blth-dcf")!;
    expect(blth.kind).toBe("model");
    if (blth.kind === "model") {
      expect(blth.modelId).toBe("blth-dcf");
      expect(blth.route).toBe("/models/blth-dcf");
      // 复审修复后 active release = 1.1.0（1.0.0 保留 retired，见 tests/versions.test.ts）。
      expect(blth.version.engineVersion).toBe("1.1.0");
    }
    expect(MODELS["blth-dcf"]).toBeDefined();
    expect(resolveModel(blth)).toBeDefined();
  });

  it("valuation-model-core resolves to the delivered 0.10.0 model", () => {
    const core = getPlayground("equity.valuation-model-core")!;
    expect(core.kind).toBe("model");
    const resolved = resolveModel(core);
    expect(resolved).toBeDefined();
    expect(resolved!.version).toBe("0.10.0");
  });

  it("cxmt-double-band resolves to the released 1.0.0 model (WP-29)", () => {
    const cxmt = getPlayground("equity.cxmt-double-band")!;
    expect(cxmt.kind).toBe("model");
    const resolved = resolveModel(cxmt);
    expect(resolved).toBeDefined();
    expect(resolved!.version).toBe("1.0.0");
  });
});
