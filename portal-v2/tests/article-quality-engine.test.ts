import { describe, expect, it } from "vitest";
import { analyze, validateConfig } from "@/lib/article-quality/engine";
import { RATING_CONFIG } from "@/lib/article-quality/config";
import { SAMPLES } from "@/lib/article-quality/samples";

const cfg = RATING_CONFIG;

function longBody(n: number, seed = "行业数据显示稳步增长。"): string {
  let s = "";
  while (s.length < n) s += seed;
  return s.slice(0, Math.max(n, 1));
}

// ── Fast reject ────────────────────────────────────────────────────────────

describe("article quality engine: fast reject", () => {
  it("fast-rejects body under 200 chars with 0/C", () => {
    const r = analyze("深度投资研报", "太短了。", "finance");
    expect(r.score).toBe(0);
    expect(r.level).toBe("C");
    expect(r.fast_rejected).toBe(true);
    expect(r.max_score).toBe(110);
  });

  it("fast-rejects blacklisted title even with long body", () => {
    for (const t of ["早报", "晚安", "快讯", "一图读懂", "速看", "速报", "早安"]) {
      const r = analyze(`${t}：市场动态`, longBody(2000), "finance");
      expect(r.score, `title ${t}`).toBe(0);
      expect(r.level).toBe("C");
      expect(r.fast_rejected).toBe(true);
    }
  });

  it("does not fast-reject normal title at exactly 200 chars", () => {
    const r = analyze("投资估值分析", "x".repeat(200), "finance");
    expect(r.fast_rejected).toBe(false);
  });

  it("uses the shipped validated config without re-validation failures", () => {
    expect(validateConfig(cfg).ok).toBe(true);
  });
});

// ── Dimensions ─────────────────────────────────────────────────────────────

describe("article quality engine: dimensions", () => {
  it("depth ladder: 5000/2000/500/under", () => {
    expect(analyze("t", longBody(5000), "finance").details.depth.score).toBe(30);
    expect(analyze("t", longBody(2000), "finance").details.depth.score).toBe(20);
    expect(analyze("t", longBody(500), "finance").details.depth.score).toBe(10);
    expect(analyze("t", longBody(499), "finance").details.depth.score).toBe(0);
  });

  it("data indicators: counts numbers/percentages/amounts", () => {
    const nums = (k: number) => Array.from({ length: k }, (_, i) => `指标数值为${i + 1}%，`).join("");
    const mk = (k: number) =>
      analyze("t", longBody(300, "填充文本内容。") + nums(k), "finance").details.data_indicators;
    expect(mk(12).score).toBe(10);
    expect(mk(6).score).toBe(7);
    expect(mk(1).score).toBe(3);
    expect(analyze("t", longBody(300, "无数字文本。"), "finance").details.data_indicators.score).toBe(0);
  });

  it("data indicators: matches ¥ and $ amounts", () => {
    const r = analyze("t", longBody(300, "文本。") + "融资¥3000万，估值$1.2亿。", "finance");
    expect(r.details.data_indicators.count).toBeGreaterThanOrEqual(2);
  });

  it("domain terms ladder with the fixed 16-term list", () => {
    const terms = ["估值", "DCF", "营收", "利润", "毛利率", "临床", "靶点", "FDA", "Phase", "NDA", "AI", "模型", "Agent", "API", "ROI", "TAM"];
    expect(terms.length).toBe(16);
    const mk = (k: number) =>
      analyze("t", longBody(300, "叙述。") + terms.slice(0, k).join("；"), "finance").details.domain_terms;
    expect(mk(6).score).toBe(8);
    expect(mk(3).score).toBe(5);
    expect(mk(1).score).toBe(2);
    expect(analyze("t", longBody(300, "无术语。"), "finance").details.domain_terms.score).toBe(0);
  });

  it("domain terms inspect body only, matching the source framework", () => {
    const r = analyze("DCF ROI TAM API Agent", longBody(300, "普通正文。"), "finance");
    expect(r.details.domain_terms.score).toBe(0);
    expect(r.details.domain_terms.matched).toEqual([]);
  });

  it("citations: tier1 beats tier2, tier2 beats none", () => {
    const t1 = analyze("t", longBody(300, "叙述。") + "来源：公开数据。", "finance").details.citations;
    const t2 = analyze("t", longBody(300, "叙述。") + "据报道。", "finance").details.citations;
    const none = analyze("t", longBody(300, "叙述。"), "finance").details.citations;
    expect(t1.score).toBe(7);
    expect(t2.score).toBe(4);
    expect(none.score).toBe(0);
  });

  it("citations inspect body only, not title", () => {
    const r = analyze("来源与报告分析", longBody(300, "普通正文。"), "finance");
    expect(r.details.citations.score).toBe(0);
    expect(r.details.citations.tier).toBeNull();
  });

  it("headings: counts Chinese numbered headings", () => {
    const mk = (k: number) =>
      analyze("t", longBody(300, "叙述。") + Array.from({ length: k }, (_, i) => `${"一二三四五六七八九十"[i]}、市场分析章节${i}`).join("\n"), "finance").details.headings;
    expect(mk(3).score).toBe(10);
    expect(mk(2).score).toBe(5);
    expect(mk(0).score).toBe(0);
  });

  it("lists: counts bullet/dash list items", () => {
    const mk = (k: number) =>
      analyze("t", longBody(300, "叙述。") + Array.from({ length: k }, (_, i) => `- 要点条目编号${i}内容`).join("\n"), "finance").details.lists;
    expect(mk(3).score).toBe(8);
    expect(mk(2).score).toBe(4);
    expect(mk(0).score).toBe(0);
  });

  it("conclusion: a matching marker scores 7", () => {
    for (const w of ["总结", "结论", "综上", "因此", "所以", "建议", "展望"]) {
      const r = analyze("t", longBody(300, "叙述。") + w, "finance").details.conclusion;
      expect(r.score, w).toBe(7);
    }
    expect(analyze("t", longBody(300, "叙述。"), "finance").details.conclusion.score).toBe(0);
  });

  it("finance profile: tiered keyword scoring sums to 30 when all tiers hit", () => {
    const full = analyze("投资策略分析", longBody(300, "估值 市场竞争 数据增长。") + "财务分析 研报 趋势 统计 规模", "finance").details.research_value;
    expect(full.score).toBe(30);
    const primary = analyze("投资估值研究", longBody(300, "叙述。"), "finance").details.research_value;
    expect(primary.score).toBeGreaterThanOrEqual(10);
    const none = analyze("标题", longBody(300, "叙述。"), "finance").details.research_value;
    expect(none.score).toBe(0);
  });

  it("profile matching: exact, fuzzy, default fallback to finance rules", () => {
    const body = longBody(300, "叙述。") + "投资 估值 财务";
    expect(analyze("t", body, "biopharma").profile).toBe("biopharma");
    expect(analyze("t", body, "clinical-trial-notes").profile).toBe("biopharma");
    expect(analyze("t", body, "ai-engineering").profile).toBe("technology");
    expect(analyze("t", body, "unknown-category").profile).toBe("finance");
  });
});

// ── Totals and levels ──────────────────────────────────────────────────────

describe("article quality engine: totals and levels", () => {
  it("ships one sample per profile that reaches the highest depth tier", () => {
    expect(Object.keys(SAMPLES)).toHaveLength(6);
    for (const [profile, sample] of Object.entries(SAMPLES)) {
      expect(sample.body.length, profile).toBeGreaterThanOrEqual(5000);
      expect(analyze(sample.title, sample.body, profile).details.depth.score, profile).toBe(30);
    }
  });

  it("score is additive across eight dimensions and capped at 110", () => {
    const r = analyze("投资估值研报分析策略", longBody(6000, "营收增长30%，毛利率15%，来源：年度报告。一、市场分析\n- 要点一内容\n- 要点二内容\n- 要点三内容\n综上，建议关注。DCF ROI TAM Agent API。"), "finance");
    const d = Object.values(r.details);
    expect(d.length).toBe(8);
    const sum = d.reduce((a, x) => a + x.score, 0);
    expect(r.score).toBe(sum);
    expect(r.score).toBeLessThanOrEqual(110);
  });

  it("level thresholds S/A/B/C", () => {
    const s = analyze("投资估值财务分析策略研报", longBody(6000, "营收增长30%，利润20%，毛利率10%，来源：报告，数据显示增长。一、市场结构\n二、竞争格局\n三、趋势展望\n- 要点甲的内容\n- 要点乙的内容\n- 要点丙的内容\n综上，建议。DCF ROI TAM AI 模型 市场 竞争 数据 统计 规模 趋势。"), "finance");
    expect(s.score).toBeGreaterThanOrEqual(80);
    expect(s.level).toBe("S");
    expect(analyze("投资估值研究", longBody(300, "叙述。"), "finance").level).toBe("C");
  });

  it("max_score is 110 and details are explainable", () => {
    const r = analyze("t", longBody(300, "x。"), "finance");
    expect(r.max_score).toBe(110);
    expect(r.details.data_indicators.count).toBeDefined();
    expect(r.details.domain_terms.count).toBeDefined();
  });
});

// ── Config validation (fail-closed) ────────────────────────────────────────

describe("article quality engine: fail-closed config validation", () => {
  it("rejects malformed configs", () => {
    const bad: unknown[] = [
      {},
      { ...cfg, fast_reject: undefined },
      { ...cfg, thresholds: { ...cfg.thresholds, levels: { S: 80 } } },
      { ...cfg, dimensions: {} },
      {
        ...cfg,
        dimensions: {
          ...cfg.dimensions,
          research_value: {
            ...cfg.dimensions.research_value,
            matching: { ...cfg.dimensions.research_value.matching, default_profile: "missing" },
          },
        },
      },
      {
        ...cfg,
        dimensions: {
          ...cfg.dimensions,
          citations: {
            ...cfg.dimensions.citations,
            tiers: [cfg.dimensions.citations.tiers[0], { ...cfg.dimensions.citations.tiers[1], pattern: "[" }],
          },
        },
      },
      {
        ...cfg,
        domain_profiles: {
          ...cfg.domain_profiles,
          finance: {
            ...cfg.domain_profiles.finance,
            keywords: {
              ...cfg.domain_profiles.finance.keywords,
              primary: { ...cfg.domain_profiles.finance.keywords.primary, score: 11 },
            },
          },
        },
      },
    ];
    for (const b of bad) expect(validateConfig(b).ok, "should reject malformed config").toBe(false);
    const errs = validateConfig({ config_version: "x" });
    expect(errs.ok).toBe(false);
    expect(errs.errors.length).toBeGreaterThan(0);
  });

  it("throws (fail-closed) when analyzing with an invalid config", () => {
    expect(() => analyze("t", longBody(300), "finance", {} as never)).toThrow(/config invalid/);
  });
});
