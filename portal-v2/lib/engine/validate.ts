import { z } from "zod";
import type { Inputs, ModelDefinition } from "./types";

/** 依据模型字段定义构建 Zod 校验器，并对输入做边界检查与类型强制。 */
export function buildSchema(model: ModelDefinition): z.ZodType<Inputs> {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of model.inputs) {
    if (f.type === "date") {
      shape[f.key] = z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, `${f.label} 需为 YYYY-MM-DD 格式`)
        .optional();
    } else if (f.type === "select") {
      const values = (f.options ?? []).map((o) => o.value);
      shape[f.key] = values.length
        ? z.enum(values as [string, ...string[]]).optional()
        : z.string().optional();
    } else if (f.type === "textarea" || f.type === "text-series") {
      // 一等文本字段类型（WP-23 0.10.0）：字符串收窄；空串保留为 ""，
      // 由模型引擎的前置校验决定是否回落服务端默认值或拒绝。
      shape[f.key] = z.string().optional();
    } else {
      let num = z.coerce
        .number({ message: `${f.label} 需为数字` })
        .finite(`${f.label} 需为有限数值`);
      if (f.min !== undefined) num = num.min(f.min, `${f.label} 不得小于 ${f.min}`);
      if (f.max !== undefined) num = num.max(f.max, `${f.label} 不得大于 ${f.max}`);
      if (f.type === "integer") num = num.int(`${f.label} 需为整数`);
      // 空串/null 视为"未提供"→走服务端默认值，而非被 coerce 静默成 0（Codex 审阅 · 中）
      shape[f.key] = z
        .preprocess((v) => (v === "" || v === null || v === undefined ? undefined : v), num)
        .optional();
    }
  }
  return z.object(shape).passthrough() as unknown as z.ZodType<Inputs>;
}

export function validateInputs(
  model: ModelDefinition,
  raw: unknown,
): { ok: true; data: Inputs } | { ok: false; errors: string[] } {
  const schema = buildSchema(model);
  const result = schema.safeParse(raw ?? {});
  if (!result.success) {
    const errors = result.error.issues.map(
      (i) => `${i.path.join(".") || "payload"}: ${i.message}`,
    );
    return { ok: false, errors };
  }
  return { ok: true, data: result.data };
}
