import type { ModelDefinition, ModelMeta } from "./types";
import { msm } from "./models/msm/definition";
import { incomeHold } from "./models/income-hold/definition";
import { logisticsDevCore } from "./models/logistics-dev-core/definition";
import { dcIdc } from "./models/dc-idc/definition";

export const MODELS: Record<string, ModelDefinition> = {
  [msm.id]: msm,
  [incomeHold.id]: incomeHold,
  [logisticsDevCore.id]: logisticsDevCore,
  [dcIdc.id]: dcIdc,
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
