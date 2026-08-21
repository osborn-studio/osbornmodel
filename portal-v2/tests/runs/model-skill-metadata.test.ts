// WP-23 复审修复：durable run 的 skill 身份共享组装（lib/runs/model-skill）。
// 真实 workbench 的最小提交（inputs + idempotencyKey）必须补齐默认 context 与
// 完整版本元组（含 sourceModelVersion）；显式 context/parentRunId 原样透传。

import { describe, expect, it } from "vitest";
import { modelSkillMetadata } from "@/lib/runs/model-skill";
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";

const model = getModel("valuation-model-core")!;
const release = getActiveRelease("valuation-model-core")!;

describe("modelSkillMetadata — valuation-model-core", () => {
  it("最小 workbench 提交：补齐默认 context 与完整版本元组（含 sourceModelVersion）", () => {
    const skill = modelSkillMetadata(model, { idempotencyKey: "k" })!;
    expect(skill.skillId).toBe("equity.valuation-model-core");
    expect(skill.runtimeKind).toBe("model");
    expect(skill.context).toMatchObject({ entityId: "valuation-model-core", currency: "CNY", unit: "CNY/share" });
    expect(skill.versionTuple).toMatchObject({
      skillVersion: "0.1.0",
      engineVersion: release.version,
      inputSchemaVersion: release.inputSchemaVersion,
      outputSchemaVersion: release.outputSchemaVersion,
      sourceModelVersion: "valuation_model.xlsx",
      releaseDigest: release.engineArtifactDigest,
    });
  });

  it("显式 context 与 parentRunId 原样透传（Buffett handoff 场景）", () => {
    const skill = modelSkillMetadata(model, {
      context: { valuationDate: "2026-08-20" },
      parentRunId: "20000000-0000-8000-8000-000000000042",
    })!;
    expect(skill.context).toEqual({ valuationDate: "2026-08-20" });
    expect(skill.parentRunId).toBe("20000000-0000-8000-8000-000000000042");
  });

  it("无 skill 映射的模型返回 undefined（行为不变）", () => {
    expect(modelSkillMetadata(getModel("income-hold")!, {})).toBeUndefined();
  });
});
