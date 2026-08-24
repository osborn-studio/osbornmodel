import type { ModelDefinition, ModelMeta } from "./types";
import { msm } from "./models/msm/definition";
import { incomeHold } from "./models/income-hold/definition";
import { logisticsDevCore } from "./models/logistics-dev-core/definition";
import { dcIdc } from "./models/dc-idc/definition";
import { blthDcf } from "./models/blth-dcf/definition";
import { valuationModelCore } from "./models/valuation-model-core/definition";
import { attachCoreAudit } from "./models/valuation-model-core/audit";
import { cxmtDoubleBand } from "./models/cxmt-double-band/model";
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
  // WP-27：cxmt-double-band 工作台适配器接入（引擎模块逐字节保持 e48f253，
  // 本 adapter 只投影扁平输入后调用 computeCxmtDoubleBand）。发布行尚未
  // 登记（releases.json 不改），withVersion 原样返回——版本元数据缺席由
  // 页面/组件显式处理（显示用引擎常量 CXMT_ENGINE_VERSION）。
  [cxmtDoubleBand.id]: withVersion(cxmtDoubleBand),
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
