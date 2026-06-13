import { describe, expect, it } from "vitest";
import { parseJsonLoose } from "../src/pipeline/json";

describe("parseJsonLoose", () => {
  it("解析纯 JSON", () => {
    expect(parseJsonLoose('{"a":1}')).toEqual({ a: 1 });
  });
  it("解析夹杂文字/代码块的 JSON", () => {
    expect(parseJsonLoose('好的，结果如下：\n```json\n{"a":1}\n```\n以上')).toEqual({ a: 1 });
  });
  it("解析多行嵌套 JSON", () => {
    expect(parseJsonLoose('前缀 {"a":{"b":[1,2]},"c":"x"} 后缀')).toEqual({ a: { b: [1, 2] }, c: "x" });
  });
  it("无 JSON 时返回 null", () => {
    expect(parseJsonLoose("没有任何对象")).toBeNull();
    expect(parseJsonLoose("{坏的json")).toBeNull();
  });
});
