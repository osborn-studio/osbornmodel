/**
 * WP-10：Playground Registry（规格 §4.4，ADR-VS-001/002）。
 *
 * 判别联合聚合 workflow 与 model 两类适配器。现有 `lib/engine/registry.ts`
 * 仍只注册确定性数值模型；Buffett Flow 只在此处以 `kind: "workflow"` 出现，
 * 永不进入 Model registry。
 *
 * 禁止：把 Buffett Flow 伪装为带 `cashflow` 的 `ModelDefinition`；
 * 在统一入口通过 `if (profile === ...)` 执行四种逻辑；在 UI 组件实现公式。
 */
import { getModel } from "@/lib/engine/registry";
import { getActiveRelease } from "@/lib/engine/versions";
import { BUFFETT_PLAYGROUND_VERSION } from "./buffett-workflow-version";
import type { ModelDefinition } from "@/lib/engine/types";
import type { VersionTuple } from "./types";

/** 版本取自 engine release 清单（单一来源）；skillVersion 等待 Catalog 新 release（WP-02/29）。 */
function engineVersionTuple(
  skillVersion: string,
  modelId: string,
  sourceModelVersion?: string,
): VersionTuple {
  const release = getActiveRelease(modelId);
  return {
    skillVersion,
    engineVersion: release?.version ?? "0.0.0",
    inputSchemaVersion: release?.inputSchemaVersion ?? "0.0.0",
    outputSchemaVersion: release?.outputSchemaVersion ?? "0.0.0",
    ...(sourceModelVersion !== undefined ? { sourceModelVersion } : {}),
    releaseDigest: release?.engineArtifactDigest ?? "",
  };
}

export const BUFFETT_SYSTEM_FLOW_SKILL_ID = "investment.buffett-system-flow" as const;
export const VALUATION_MODEL_CORE_SKILL_ID = "equity.valuation-model-core" as const;
export const CXMT_DOUBLE_BAND_SKILL_ID = "equity.cxmt-double-band" as const;
export const BLTH_DCF_SKILL_ID = "equity.blth-dcf" as const;

export type WorkflowPlaygroundDefinition = {
  kind: "workflow";
  skillId: typeof BUFFETT_SYSTEM_FLOW_SKILL_ID;
  route: string;
  workflowId: string;
  version: VersionTuple;
};

export type ModelPlaygroundDefinition = {
  kind: "model";
  skillId:
    | typeof VALUATION_MODEL_CORE_SKILL_ID
    | typeof CXMT_DOUBLE_BAND_SKILL_ID
    | typeof BLTH_DCF_SKILL_ID;
  route: string;
  modelId: string;
  version: VersionTuple;
};

export type PlaygroundDefinition = WorkflowPlaygroundDefinition | ModelPlaygroundDefinition;

/**
 * engine 尚未交付（valuation-model-core / cxmt-double-band 属 WP-21/WP-25）的
 * model 条目在此登记为 planned；resolveModel 对 planned 条目 fail-closed 返回
 * undefined，统一入口不得对其发起运行。
 */
export type ModelPlaygroundDefinitionWithAvailability = ModelPlaygroundDefinition & {
  engineAvailable: boolean;
};

export const PLAYGROUNDS: readonly PlaygroundDefinition[] = [
  {
    kind: "workflow",
    skillId: BUFFETT_SYSTEM_FLOW_SKILL_ID,
    route: "/playground/buffett-system-flow",
    workflowId: "buffett-system-flow",
    // WP-2D：采用已验收内核版本元组（见 ./buffett-workflow-version；与内核
    // BUFFETT_WORKFLOW_VERSION 逐位相等，消除 0.0.0/空 digest 占位）。
    version: BUFFETT_PLAYGROUND_VERSION,
  },
  {
    kind: "model",
    skillId: VALUATION_MODEL_CORE_SKILL_ID,
    route: "/models/valuation-model-core",
    modelId: "valuation-model-core",
    version: engineVersionTuple("0.1.0", "valuation-model-core", "valuation_model.xlsx"),
  },
  {
    kind: "model",
    skillId: CXMT_DOUBLE_BAND_SKILL_ID,
    route: "/models/cxmt-double-band",
    modelId: "cxmt-double-band",
    version: engineVersionTuple("0.1.0", "cxmt-double-band", "CXMT V7.4"),
  },
  {
    kind: "model",
    skillId: BLTH_DCF_SKILL_ID,
    route: "/models/blth-dcf",
    modelId: "blth-dcf",
    version: engineVersionTuple("0.1.0", "blth-dcf", "BLTH Excel baseline v6.38"),
  },
] as const;

/** 注册表结构校验：skillId / route / modelId / workflowId 全局唯一。 */
export function validatePlaygroundRegistry(
  definitions: readonly PlaygroundDefinition[],
): string[] {
  const errors: string[] = [];
  const byKey = (key: "skillId" | "route" | "modelId" | "workflowId") => {
    const seen = new Map<string, number>();
    for (const def of definitions) {
      const value = (def as Record<string, unknown>)[key];
      if (typeof value !== "string") continue;
      seen.set(value, (seen.get(value) ?? 0) + 1);
    }
    for (const [value, count] of seen) {
      if (count > 1) errors.push(`duplicate playground ${key}: ${value} (${count})`);
    }
  };
  byKey("skillId");
  byKey("route");
  byKey("modelId");
  byKey("workflowId");
  return errors;
}

const REGISTRY_ERRORS = validatePlaygroundRegistry(PLAYGROUNDS);
if (REGISTRY_ERRORS.length > 0) {
  throw new Error(`invalid playground registry: ${REGISTRY_ERRORS.join("; ")}`);
}

export function listPlaygrounds(): readonly PlaygroundDefinition[] {
  return PLAYGROUNDS;
}

export function getPlayground(skillId: string): PlaygroundDefinition | undefined {
  return PLAYGROUNDS.find((def) => def.skillId === skillId);
}

/** modelId → skillId（仅已登记 skill 映射的模型；供 durable run 路由标注 skill 身份）。 */
export function skillIdForModel(modelId: string): string | undefined {
  const def = PLAYGROUNDS.find(
    (d): d is ModelPlaygroundDefinition => d.kind === "model" && d.modelId === modelId,
  );
  return def?.skillId;
}

/** 对 model 类条目解析可执行 engine；planned/未交付条目返回 undefined。 */
export function resolveModel(
  definition: PlaygroundDefinition,
): (ModelDefinition & { playground: ModelPlaygroundDefinition }) | undefined {
  if (definition.kind !== "model") return undefined;
  const model = getModel(definition.modelId);
  if (!model || !model.version) return undefined;
  return { ...model, playground: definition };
}

// Finance navigation is separate from executable adapters until each release passes its gate.
export { FINANCE_WORKBENCHES, FINANCE_CAPABILITIES, financeCapabilityRoute } from "./finance-registry";
