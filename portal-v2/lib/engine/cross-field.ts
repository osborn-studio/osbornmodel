import type { Inputs, ModelDefinition } from "./types";
import { crossValidateBlthInputs, type BlthCrossFieldViolation } from "./models/blth-dcf/audit";
import { crossValidateCoreInputs, type CoreCrossFieldViolation } from "./models/valuation-model-core/audit";
import { crossValidateCxmtInputs, type CxmtCrossFieldViolation } from "./models/cxmt-double-band/model";

/**
 * WP-28：模型级跨字段校验分发（规格 §9.3）。
 *
 * 单字段边界由 InputField min/max + validate.ts 强制；需要跨输入关系的规则
 * （如 WACC>g）在各模型自己的 audit/validation 模块声明，此处按 modelId 分发。
 * 未声明的模型返回空数组，行为与 WP-28 之前完全一致。
 *
 * 返回结构化违规（Fix-5）：code 为稳定错误码（如 WACC_NOT_GREATER_THAN_G），
 * compute / durable-run 边界据此返回 typed error，而不是折叠为 INPUT_INVALID。
 *
 * 注意：本模块不属于 sharedEngineFiles 摘要闭包（它不参与 effective inputs 的
 * coercion；只是在其结果之上追加拒绝条件），blth 规则本身随 blth artifact 摘要发布。
 */
export type CrossFieldViolation = BlthCrossFieldViolation | CoreCrossFieldViolation | CxmtCrossFieldViolation;

export function crossValidateModel(model: ModelDefinition, inputs: Inputs): CrossFieldViolation[] {
  if (model.id === "blth-dcf") return crossValidateBlthInputs(inputs);
  if (model.id === "valuation-model-core") return crossValidateCoreInputs(inputs);
  // WP-27：cxmt 引擎 audit 模块逐字节冻结，跨字段规则声明在适配器 model.ts。
  if (model.id === "cxmt-double-band") return crossValidateCxmtInputs(inputs);
  return [];
}
