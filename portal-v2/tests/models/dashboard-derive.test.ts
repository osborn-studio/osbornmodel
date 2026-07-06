// golden：锁定 MarketDashboard / OpsDashboard 抽取前的纯计算行为，逐字对照原文件内联公式。
import { describe, it, expect } from "vitest";
import { num, marketDerived, opsDerived } from "@/lib/models/dashboard/derive";

describe("num", () => {
  it("解析合法数字字符串", () => {
    expect(num("12.5")).toBe(12.5);
  });
  it("空字符串 → 0", () => {
    expect(num("")).toBe(0);
  });
  it("非数字字符串 → 0", () => {
    expect(num("abc")).toBe(0);
  });
  it("数字前缀 + 非法后缀 → 取前缀（parseFloat 行为）", () => {
    expect(num("3x")).toBe(3);
  });
});

describe("marketDerived", () => {
  it("supply=0 时 absorption 为 0（避免除零）", () => {
    const r = marketDerived({ supply: 0, demand: 100, trend: [] });
    expect(r.absorption).toBe(0);
    expect(r.balance).toBe(-100);
  });
  it("trend 少于 2 点时 rentDelta 为 0", () => {
    const r0 = marketDerived({ supply: 100, demand: 50, trend: [] });
    expect(r0.rentDelta).toBe(0);
    const r1 = marketDerived({ supply: 100, demand: 50, trend: [{ period: "Q1", rent: 40, price: 100 }] });
    expect(r1.rentDelta).toBe(0);
  });
  it("MarketDashboard DEFAULTS 数值（supply=320, demand=285, trend 44→48）", () => {
    const r = marketDerived({
      supply: 320,
      demand: 285,
      trend: [
        { period: "2024Q1", rent: 44, price: 9800 },
        { period: "2024Q2", rent: 45.5, price: 10100 },
        { period: "2024Q3", rent: 47, price: 10400 },
        { period: "2024Q4", rent: 48, price: 10600 },
      ],
    });
    expect(r.balance).toBe(35);
    expect(r.absorption).toBeCloseTo((285 / 320) * 100, 10);
    expect(r.rentDelta).toBe(4);
  });
});

describe("opsDerived", () => {
  it("revenue=0 时 margin 为 0（避免除零）", () => {
    const r = opsDerived({ revenue: 0, opex: 50 });
    expect(r.margin).toBe(0);
    expect(r.noi).toBe(-50);
  });
  it("OpsDashboard DEFAULTS 数值（revenue=18600, opex=5200）", () => {
    const r = opsDerived({ revenue: 18600, opex: 5200 });
    expect(r.noi).toBe(13400);
    expect(r.margin).toBeCloseTo((13400 / 18600) * 100, 10);
  });
});
