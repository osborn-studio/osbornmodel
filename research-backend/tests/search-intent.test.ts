import { describe, expect, it } from "vitest";
import { classifyIntent } from "../src/providers/search/intent";

describe("classifyIntent", () => {
  it.each([
    ["宁德时代 最新 动态", "news"],
    ["特斯拉 本周新闻", "news"],
    ["NVIDIA latest breaking news", "news"],
    ["贵州茅台 2025 年报 公告", "authoritative"],
    ["Apple 10-K filing", "authoritative"],
    ["比亚迪 招股书", "authoritative"],
    ["Tesla SEC annual report", "authoritative"],
    ["数据中心 行业 市场规模", "general"],
    ["macro outlook china GDP", "general"],
  ] as const)("%s → %s", (q, expected) => {
    expect(classifyIntent(q)).toBe(expected);
  });
  it("权威优先于新闻（两者都命中时）", () => {
    expect(classifyIntent("茅台 最新 年报 公告")).toBe("authoritative");
  });
  it("永不自动判 context（仅显式）", () => {
    expect(classifyIntent("给模型的研究上下文")).not.toBe("context");
  });
  it("filing 需词边界：profiling 不误判权威", () => {
    expect(classifyIntent("customer profiling techniques")).toBe("general");
  });
  it("filings 复数仍命中权威", () => {
    expect(classifyIntent("Tesla SEC filings")).toBe("authoritative");
  });
});
