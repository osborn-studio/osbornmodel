import type { Inputs, ModelDefinition } from "./types";
import { crossValidateBlthInputs } from "./models/blth-dcf/audit";

/**
 * WP-28：模型级跨字段校验分发（规格 §9.3）。
 *
 * 单字段边界由 InputField min/max + validate.ts 强制；需要跨输入关系的规则
 * （如 WACC>g）在各模型自己的 audit/validation 模块声明，此处按 modelId 分发。
 * 未声明的模型返回空数组，行为与 WP-28 之前完全一致。
 *
 * 注意：本模块不属于 sharedEngineFiles 摘要闭包（它不参与 effective inputs 的
 * coercion；只是在其结果之上追加拒绝条件），blth 规则本身随 blth artifact 摘要发布。
 */
export function crossValidateModel(model: ModelDefinition, inputs: Inputs): string[] {
  if (model.id === "blth-dcf") return crossValidateBlthInputs(inputs);
  return [];
}
