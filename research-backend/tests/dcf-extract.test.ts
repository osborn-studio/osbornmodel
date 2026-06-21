import { describe, expect, it } from "vitest";
import { coerceAssumptions, extractAssumptions } from "../src/dcf/extract";
import { MockLlm, MockSearch } from "../src/providers/mock";

const VALID_JSON = JSON.stringify({
  revenueLines: [
    { name: "白酒", baseRevenue: 1200, cagr: 0.12, note: "核心" },
    { name: "系列酒", baseRevenue: 200, cagr: 0.08 },
  ],
  grossMarginPct: 0.91,
  sgaPct: 0.1,
  rdPct: 0.01,
  sbcPct: 0.01,
  daPct: 0.02,
  capexPct: 0.03,
  wcPctOfRev: 0.05,
  taxRate: 0.25,
  wacc: 0.09,
  terminalG: 0.03,
  forecastYears: 10,
  sharesDiluted: 12.56,
  netDebt: -1800,
  exitEvEbitda: 18,
  currency: "CNY",
  currencyUnit: "亿",
});

describe("extractAssumptions", () => {
  it("MockLlm 返回合法 JSON → 解析为假设", async () => {
    const llm = new MockLlm([{ match: "DCF", reply: VALID_JSON }]);
    const a = await extractAssumptions(llm, undefined, "贵州茅台");
    expect(a.revenueLines).toHaveLength(2);
    expect(a.revenueLines[0].name).toBe("白酒");
    expect(a.grossMarginPct).toBeCloseTo(0.91, 6);
    expect(a.wacc).toBeCloseTo(0.09, 6);
    expect(a.currency).toBe("CNY");
    expect(a.sharesDiluted).toBeCloseTo(12.56, 6);
  });

  it("坏 JSON → 行业默认兜底，不崩", async () => {
    const llm = new MockLlm([{ match: "DCF", reply: "完全不是 JSON，模型胡言乱语" }]);
    const a = await extractAssumptions(llm, undefined, "某公司");
    expect(a.wacc).toBeCloseTo(0.1, 6);
    expect(a.terminalG).toBeCloseTo(0.03, 6);
    expect(a.taxRate).toBeCloseTo(0.25, 6);
    expect(a.exitEvEbitda).toBe(12);
    expect(a.forecastYears).toBe(8);
    expect(a.revenueLines.length).toBeGreaterThanOrEqual(1); // §C 至少一条
  });

  it("LLM 调用抛错 → 仍兜底返回默认", async () => {
    const llm = new MockLlm([{ match: "DCF", reply: "", fail: true }]);
    const a = await extractAssumptions(llm, undefined, "某公司");
    expect(a.revenueLines.length).toBeGreaterThanOrEqual(1);
    expect(a.wacc).toBeCloseTo(0.1, 6);
  });

  it("有 search → 先检索补上下文（prompt 含检索摘要），仍能解析", async () => {
    const llm = new MockLlm([{ match: "DCF", reply: VALID_JSON }]);
    const search = new MockSearch([{ title: "茅台 2023 年报", url: "https://x", snippet: "营收 1476 亿" }]);
    const a = await extractAssumptions(llm, search, "贵州茅台");
    expect(a.revenueLines[0].name).toBe("白酒");
    expect(llm.calls[0].prompt).toContain("茅台 2023 年报");
  });
});

describe("coerceAssumptions（校验兜底）", () => {
  it("数值越界归一 / 至少一条 revenueLine", () => {
    const a = coerceAssumptions(
      { grossMarginPct: 5, wacc: 999, terminalG: 0.5, sharesDiluted: 0, revenueLines: [] },
      "x",
    );
    expect(a.grossMarginPct).toBeLessThanOrEqual(1);
    expect(a.wacc).toBeLessThanOrEqual(0.3);
    expect(a.terminalG).toBeLessThan(a.wacc); // 保证 wacc > g
    expect(a.sharesDiluted).toBeGreaterThan(0);
    expect(a.revenueLines.length).toBeGreaterThanOrEqual(1);
  });

  it("null / 非对象 → 全默认", () => {
    const a = coerceAssumptions(null, "x");
    expect(a.wacc).toBeCloseTo(0.1, 6);
    expect(a.revenueLines.length).toBeGreaterThanOrEqual(1);
  });
});
