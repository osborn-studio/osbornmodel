// WP-23（0.10.0 第三轮修复）：一等 textarea / text-series 字段类型的校验、默认值
// 与声明面测试。文本字段类型定义在 Core 本地契约
// (lib/engine/models/valuation-model-core/fields.ts)，不进入共享 FieldType；
// 校验经 lib/engine/text-fields.ts 的适配入口（共享 validate.ts 字节回到 d0ce623）。

import { describe, expect, it } from "vitest";
import type { InputField, ModelDefinition } from "@/lib/engine/types";
import { validateInputsIncludingTextFields, isTextFieldType } from "@/lib/engine/text-fields";
import { getModel } from "@/lib/engine/registry";
import type { CoreInputField } from "@/lib/engine/models/valuation-model-core/fields";

function modelWith(fields: InputField[]): ModelDefinition {
  return {
    id: "field-type-probe",
    name: "probe",
    currency: "CNY",
    description: "probe",
    inputs: fields,
    outputs: [],
    compute: () => ({ outputs: {}, cashflow: [], cashflowSeries: [], sensitivity: [], waterfall: [] }),
  };
}

const textSeries: CoreInputField = {
  key: "series", label: "序列", type: "text-series", default: "1; 2; 3", group: "g",
};
const textarea: CoreInputField = {
  key: "notes", label: "备注", type: "textarea", default: "", group: "g",
};

describe("一等文本字段类型 — 校验适配（本地运行时判别，不改共享 validate.ts）", () => {
  it("text-series / textarea 接受字符串（含空串与全角分隔符），拒绝非字符串", () => {
    const model = modelWith([textSeries, textarea] as InputField[]);
    expect(validateInputsIncludingTextFields(model, { series: "120, 180；240", notes: "任意备注" }).ok).toBe(true);
    expect(validateInputsIncludingTextFields(model, { series: "" }).ok).toBe(true);
    // 数字被拒绝（一等字符串类型，不做 coerce）。
    expect(validateInputsIncludingTextFields(model, { series: 123 }).ok).toBe(false);
    expect(validateInputsIncludingTextFields(model, { notes: 42 }).ok).toBe(false);
  });

  it("未提交时回落服务端默认值（适配层不注入键）", () => {
    const model = modelWith([textSeries] as InputField[]);
    const result = validateInputsIncludingTextFields(model, {});
    expect(result.ok).toBe(true);
    if (result.ok) expect("series" in result.data).toBe(false);
  });

  it("与其他类型并存（number/percent/select 校验不受影响，min-max 仍由共享 zod 强制）", () => {
    const model = modelWith([
      textSeries,
      { key: "n", label: "数", type: "number", default: 1, group: "g", min: 0 },
      { key: "mode", label: "模式", type: "select", default: "a", group: "g", options: [{ value: "a", label: "A" }] },
    ] as InputField[]);
    const ok = validateInputsIncludingTextFields(model, { series: "1; 2", n: 5, mode: "a" });
    expect(ok.ok).toBe(true);
    expect(validateInputsIncludingTextFields(model, { n: -1 }).ok).toBe(false);
    expect(validateInputsIncludingTextFields(model, { mode: "zzz" }).ok).toBe(false);
    expect(validateInputsIncludingTextFields(model, { series: "1; 2", n: -1 }).ok).toBe(false);
  });

  it("isTextFieldType 运行时判别（共享 UI / 校验边界的本地判别面）", () => {
    expect(isTextFieldType("text-series")).toBe(true);
    expect(isTextFieldType("textarea")).toBe(true);
    for (const t of ["number", "percent", "currency", "date", "integer", "select"]) {
      expect(isTextFieldType(t)).toBe(false);
    }
  });
});

describe("声明面 — valuation-model-core 0.10.0（Core 本地契约）", () => {
  const model = getModel("valuation-model-core")!;

  it("六个 statement 序列均为 text-series；statementFcff 不再是空 options 的 select", () => {
    const series = model.inputs.filter((f) => f.key.startsWith("statement"));
    expect(series).toHaveLength(6);
    for (const f of series) {
      expect(isTextFieldType(f.type)).toBe(true);
      expect(f.type).toBe("text-series");
      expect(f.default).toBeTypeOf("string");
      expect((f.default as string).length).toBeGreaterThan(0);
    }
    const fcff = model.inputs.find((f) => f.key === "statementFcff")!;
    expect(fcff.type).toBe("text-series");
  });

  it("全 registry 无「无 options 的 select」声明（共享面特例清零）", () => {
    const allFields: InputField[] = [];
    for (const probe of [model, getModel("blth-dcf")!, getModel("income-hold")!]) {
      allFields.push(...probe.inputs);
    }
    expect(allFields.filter((f) => f.type === "select" && (f.options?.length ?? 0) === 0)).toEqual([]);
    expect(allFields.filter((f) => isTextFieldType(f.type)).length).toBeGreaterThanOrEqual(6);
  });
});
