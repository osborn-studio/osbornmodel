import { validateInputs } from "./validate";
import type { Inputs, ModelDefinition } from "./types";

/**
 * WP-23（0.10.0 第三轮修复）：一等文本字段类型（`textarea` / `text-series`）的
 * 校验适配层。
 *
 * 文本字段类型只存在于声明它的模型的本地契约（如
 * models/valuation-model-core/fields.ts），不进入共享 FieldType——共享引擎源
 * （types.ts / validate.ts）与 sharedEngineDigest 保持 d0ce623 字节不变。共享
 * zod 边界（buildSchema）对共享 FieldType 之外的字段会按数值 coercion 处理，
 * 因此这里以**本地运行时判别**（字段 type 字符串值）识别文本字段，剥离后走
 * 共享 validateInputs（其余字段的 coercion / min-max 语义逐字不变），再把已
 * 校验的字符串值并回有效输入：
 *  - 未提交 → 不注入键（回落服务端默认值，与共享 preprocess 语义一致）；
 *  - 字符串（含空串与全角分隔符）→ 原样通过；
 *  - 非字符串 → fail-closed（一等字符串类型，不做数值 coerce）。
 */

/** 运行时判别：字段类型是否本地一等文本类型（与共享 FieldType 无耦合）。 */
export function isTextFieldType<T extends string>(type: T): type is T & ("textarea" | "text-series") {
  return type === "textarea" || type === "text-series";
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * validateInputs 的文本字段兼容入口：行为对未声明文本字段的模型与共享
 * validateInputs 完全一致（直接委托）。
 */
export function validateInputsIncludingTextFields(
  model: ModelDefinition,
  raw: unknown,
): { ok: true; data: Inputs } | { ok: false; errors: string[] } {
  const textFields = model.inputs.filter((f) => isTextFieldType(f.type));
  if (textFields.length === 0 || !isPlainRecord(raw)) {
    return validateInputs(model, raw);
  }
  const textKeys = new Set(textFields.map((f) => f.key));
  const stripped: Record<string, unknown> = {};
  const textValues: Inputs = {};
  const errors: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (!textKeys.has(key)) stripped[key] = value;
  }
  for (const f of textFields) {
    const value = (raw as Record<string, unknown>)[f.key];
    if (value === undefined) continue; // 未提交 → 不注入键，回落服务端默认值
    if (typeof value !== "string") {
      errors.push(`${f.label} 需为字符串`);
      continue;
    }
    textValues[f.key] = value;
  }
  if (errors.length > 0) return { ok: false, errors };
  const base = validateInputs(model, stripped);
  if (!base.ok) return base;
  return { ok: true, data: { ...base.data, ...textValues } };
}
