import { describe, it, expect } from "vitest";
import { canonicalize, assertAllFinite, CanonicalError } from "@/lib/engine/canonical";
import { sha256Hex, canonicalDigest } from "@/lib/engine/digest";

/**
 * AC-08 —— LOAD-BEARING 规范化向量（架构 ADR-003）。
 * 三元组：对象 → 规范化字符串 → 哈希。覆盖：键序置换、unicode、负零、≥1e21、
 * 17 位有效数字、<1e-6，以及输入/输出的非有限值护栏。运行于 Vitest（Node/V8）。
 */
describe("AC-08 canonical serialization (load-bearing vectors)", () => {
  it("键序无关：置换的键产出同一规范化字符串", () => {
    const a = { b: 2, a: 1, c: 3 };
    const b = { c: 3, a: 1, b: 2 };
    expect(canonicalize(a)).toBe('{"a":1,"b":2,"c":3}');
    expect(canonicalize(b)).toBe('{"a":1,"b":2,"c":3}');
    expect(canonicalize(a)).toBe(canonicalize(b));
  });

  it("嵌套对象递归排序键", () => {
    const v = { z: { y: 2, x: 1 }, a: [{ n: 2, m: 1 }] };
    expect(canonicalize(v)).toBe('{"a":[{"m":1,"n":2}],"z":{"x":1,"y":2}}');
  });

  it("unicode：非 ASCII 原样保留（UTF-8），键按 UTF-16 码元排序", () => {
    const v = { "kéy": "vàlue", emoji: "🚀", "中": "文" };
    expect(canonicalize(v)).toBe('{"emoji":"🚀","kéy":"vàlue","中":"文"}');
  });

  it("负零归一为 \"0\"", () => {
    expect(canonicalize(-0)).toBe("0");
    expect(canonicalize({ a: -0 })).toBe('{"a":0}');
    expect(Object.is(-0, -0)).toBe(true); // sanity：-0 确实是 -0
  });

  it("≥1e21 用指数记法（V8 原生 toString）", () => {
    expect(canonicalize(1e21)).toBe("1e+21");
    expect(canonicalize(5e21)).toBe("5e+21");
    expect(canonicalize({ big: 1e21 })).toBe('{"big":1e+21}');
  });

  it("17 位有效数字保真（最短可回读表示）", () => {
    expect(canonicalize(0.1 + 0.2)).toBe("0.30000000000000004");
    expect(canonicalize(0.30000000000000004)).toBe("0.30000000000000004");
  });

  it("<1e-6 用指数记法", () => {
    expect(canonicalize(1e-7)).toBe("1e-7");
    expect(canonicalize(5e-7)).toBe("5e-7");
    expect(canonicalize({ tiny: 1e-7 })).toBe('{"tiny":1e-7}');
  });

  it("其它基础类型：null / bool / 字符串转义 / 数组保序", () => {
    expect(canonicalize(null)).toBe("null");
    expect(canonicalize(true)).toBe("true");
    expect(canonicalize({ s: 'a"b\\c\n' })).toBe('{"s":"a\\"b\\\\c\\n"}');
    expect(canonicalize([3, 1, 2])).toBe("[3,1,2]");
  });
});

describe("AC-08 non-finite guard (inputs AND outputs)", () => {
  it("canonicalize 遇 NaN/Infinity 抛 CanonicalError", () => {
    expect(() => canonicalize(NaN)).toThrow(CanonicalError);
    expect(() => canonicalize(Infinity)).toThrow(CanonicalError);
    expect(() => canonicalize(-Infinity)).toThrow(CanonicalError);
    expect(() => canonicalize({ x: 1, y: Infinity })).toThrow(CanonicalError);
    expect(() => canonicalize([1, NaN])).toThrow(CanonicalError);
  });

  it("assertAllFinite 护栏——输入形状", () => {
    expect(() => assertAllFinite({ rent_psm_month: 100, occupancy: 0.95 }, "input")).not.toThrow();
    expect(() => assertAllFinite({ occupancy: NaN }, "input")).toThrow(CanonicalError);
  });

  it("assertAllFinite 护栏——输出形状（xirr 非收敛可产出非有限输出）", () => {
    expect(() => assertAllFinite({ levered_irr: 0.2, equity_multiple: 2.4 }, "output")).not.toThrow();
    expect(() => assertAllFinite({ levered_irr: Infinity }, "output")).toThrow(CanonicalError);
    expect(() => assertAllFinite({ unlevered_irr: NaN }, "output")).toThrow(CanonicalError);
  });
});

describe("AC-08 digest (crypto.subtle SHA-256)", () => {
  it("已知答案：sha256Hex(\"abc\")", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("canonicalDigest：键序置换得到同一摘要", async () => {
    const a = { b: 2, a: 1, c: 3 };
    const b = { c: 3, a: 1, b: 2 };
    const da = await canonicalDigest(a);
    const db = await canonicalDigest(b);
    expect(da).toBe(db);
    expect(da).toBe("sha256:" + (await sha256Hex(canonicalize(a))));
  });

  it("canonicalDigest：不同内容 → 不同摘要", async () => {
    expect(await canonicalDigest({ a: 1 })).not.toBe(await canonicalDigest({ a: 2 }));
  });
});
