import type { ModelDefinition, ModelMeta } from "./types";
import { msm } from "./models/msm/definition";
import { incomeHold } from "./models/income-hold/definition";
import { logisticsDevCore } from "./models/logistics-dev-core/definition";
import { dcIdc } from "./models/dc-idc/definition";
import { blthDcf } from "./models/blth-dcf/definition";
import { valuationModelCore } from "./models/valuation-model-core/definition";
import { attachCoreAudit } from "./models/valuation-model-core/audit";
import { getActiveRelease } from "./versions";

/**
 * 从 release 清单注入版本元数据（附加，单一来源 = releases.json）。
 * 展开 `...def` 保留 compute/inputs/outputs 引用与行为不变（AC-04）；
 * 仅新增 version / inputSchemaVersion / outputSchemaVersion 三个附加字段。
 */
function withVersion(def: ModelDefinition): ModelDefinition {
  const rel = getActiveRelease(def.id);
  if (!rel) return def;
  return {
    ...def,
    version: rel.version,
    inputSchemaVersion: rel.inputSchemaVersion,
    outputSchemaVersion: rel.outputSchemaVersion,
  };
}

export const MODELS: Record<string, ModelDefinition> = {
  [msm.id]: withVersion(msm),
  [incomeHold.id]: withVersion(incomeHold),
  [logisticsDevCore.id]: withVersion(logisticsDevCore),
  [dcIdc.id]: withVersion(dcIdc),
  [blthDcf.id]: withVersion(blthDcf),
  // WP-23：审计层经 registry 附加（attachCoreAudit 只 additive 追加 checks/
  // structuredWarnings/sources，数值逐位不变）；0.9.0 冻结文件与 artifact digest
  // 保持不变（与 cross-field.ts 同为发布闭包外的 additive 层）。
  [valuationModelCore.id]: withVersion(attachCoreAudit(valuationModelCore)),
};

export function listModels(): ModelMeta[] {
  return Object.values(MODELS).map(({ compute, ...meta }) => {
    void compute;
    return meta;
  });
}

export function getModel(id: string): ModelDefinition | undefined {
  return MODELS[id];
}
