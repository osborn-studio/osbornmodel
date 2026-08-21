// WP-23（0.10.0）：一等 textarea / text-series 字段类型的 schema 校验、默认值与
// 声明面测试。空 select 特例（无 options 的 select）已从共享面移除。

import { describe, expect, it } from "vitest";
import type { InputField, ModelDefinition } from "@/lib/engine/types";
import { validateInputs } from "@/lib/engine/validate";
import { getModel } from "@/lib/engine/registry";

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

const textSeries: InputField = {
  key: "series", label: "序列", type: "text-series", default: "1; 2; 3", group: "g",
};
const textarea: InputField = {
  key: "notes", label: "备注", type: "textarea", default: "", group: "g",
};

describe("一等文本字段类型 — schema 校验", () => {
  it("text-series / textarea 接受字符串（含空串与全角分隔符），拒绝非字符串", () => {
    const model = modelWith([textSeries, textarea]);
    expect(validateInputs(model, { series: "120, 180；240", notes: "任意备注" }).ok).toBe(true);
    expect(validateInputs(model, { series: "" }).ok).toBe(true);
    // 数字被拒绝（一等字符串类型，不做 coerce）。
    expect(validateInputs(model, { series: 123 }).ok).toBe(false);
    expect(validateInputs(model, { notes: 42 }).ok).toBe(false);
  });

  it("未提交时回落服务端默认值（schema 不注入键）", () => {
    const model = modelWith([textSeries]);
    const result = validateInputs(model, {});
    expect(result.ok).toBe(true);
    if (result.ok) expect("series" in result.data).toBe(false);
  });

  it("buildSchema 与其他类型并存（number/percent/select 校验不受影响）", () => {
    const model = modelWith([
      textSeries,
      { key: "n", label: "数", type: "number", default: 1, group: "g", min: 0 },
      { key: "mode", label: "模式", type: "select", default: "a", group: "g", options: [{ value: "a", label: "A" }] },
    ]);
    const ok = validateInputs(model, { series: "1; 2", n: 5, mode: "a" });
    expect(ok.ok).toBe(true);
    expect(validateInputs(model, { n: -1 }).ok).toBe(false);
    expect(validateInputs(model, { mode: "zzz" }).ok).toBe(false);
  });
});

describe("声明面 — valuation-model-core 0.10.0", () => {
  const model = getModel("valuation-model-core")!;

  it("六个 statement 序列均为 text-series；statementFcff 不再是空 options 的 select", () => {
    const series = model.inputs.filter((f) => f.key.startsWith("statement"));
    expect(series).toHaveLength(6);
    for (const f of series) {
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
    expect(allFields.filter((f) => f.type === "text-series" || f.type === "textarea").length).toBeGreaterThanOrEqual(6);
  });
});
