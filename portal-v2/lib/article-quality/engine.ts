// Deterministic 110-point article quality engine (8 atomic dimensions).
// Pure functions, zero network, zero storage, zero execution of article
// content — it is only ever scanned as data. TypeScript port with exact
// scoring parity to the validated skill-catalog engine.
import { RATING_CONFIG } from "./config";
import type { AnalysisDetails, AnalysisResult, ProfileId, RatingConfig } from "./types";

export function validateConfig(cfg: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const fail = (m: string) => errors.push(m);
  if (!cfg || typeof cfg !== "object") return { ok: false, errors: ["config must be an object"] };
  const c = cfg as RatingConfig;
  if (typeof c.config_version !== "string" || !c.config_version) fail("config_version missing");
  if (c.max_score !== 110) fail("max_score must be 110");
  const fr = c.fast_reject;
  if (!fr || typeof fr.min_body_length !== "number" || !Array.isArray(fr.title_blacklist) || fr.title_blacklist.length === 0)
    fail("fast_reject requires numeric min_body_length and non-empty title_blacklist");
  const lv = c.thresholds?.levels;
  if (!lv || typeof lv.S !== "number" || typeof lv.A !== "number" || typeof lv.B !== "number")
    fail("thresholds.levels must define numeric S/A/B");
  else if (!(c.max_score >= lv.S && lv.S > lv.A && lv.A > lv.B && lv.B >= 0))
    fail("thresholds.levels must descend within max_score: S > A > B >= 0");
  const d = c.dimensions;
  const dims = ["depth", "data_indicators", "domain_terms", "citations", "headings", "lists", "conclusion", "research_value"] as const;
  if (!d) fail("dimensions missing");
  else {
    for (const k of dims) if (!d[k]) fail(`dimensions.${k} missing`);
    if (dims.every((k) => typeof d[k]?.max === "number") &&
        dims.reduce((sum, k) => sum + (d[k]?.max ?? 0), 0) !== c.max_score)
      fail("dimension maxima must sum to max_score");
    for (const k of ["data_indicators", "domain_terms", "headings", "lists"] as const) {
      if (d[k] && !Array.isArray(d[k]?.ladder)) fail(`dimensions.${k}.ladder must be an array`);
    }
    if (d.depth && !Array.isArray(d.depth.ladder)) fail("dimensions.depth.ladder must be an array");
    if (d.citations && !Array.isArray(d.citations.tiers)) fail("dimensions.citations.tiers must be an array");
    if (d.conclusion && typeof d.conclusion.score !== "number") fail("dimensions.conclusion.score must be numeric");
    const patternEntries: [string, string | undefined][] = [
      ["data_indicators", d.data_indicators?.pattern],
      ...(d.citations?.tiers ?? []).map((t, i): [string, string | undefined] => [`citations.tiers[${i}]`, t.pattern]),
      ["headings", d.headings?.pattern],
      ["lists", d.lists?.pattern],
      ["conclusion", d.conclusion?.pattern],
    ];
    for (const [name, pattern] of patternEntries) {
      if (typeof pattern !== "string") continue;
      try { new RegExp(pattern); } catch { fail(`dimensions.${name} pattern is invalid`); }
    }
  }
  const dp = c.domain_profiles;
  if (!dp || !dp.finance) fail("domain_profiles.finance missing");
  else {
    for (const [name, p] of Object.entries(dp)) {
      const tiers = p?.keywords?.primary && p?.keywords?.secondary && p?.keywords?.tertiary && p?.keywords?.research_weight_bonus;
      if (!tiers) fail(`domain_profiles.${name} must define primary/secondary/tertiary/research_weight_bonus keyword tiers`);
      else {
        for (const [tier, t] of Object.entries(p.keywords)) {
          if (!Array.isArray(t.list) || t.list.length === 0 || typeof t.score !== "number")
            fail(`domain_profiles.${name}.keywords.${tier} requires non-empty list and numeric score`);
        }
        const profileMax = Object.values(p.keywords).reduce((sum, t) => sum + (typeof t.score === "number" ? t.score : 0), 0);
        if (profileMax !== d?.research_value?.max)
          fail(`domain_profiles.${name} keyword scores must sum to research_value.max`);
      }
    }
    const matching = d?.research_value?.matching;
    if (!matching || !Array.isArray(matching.exact_categories) || !Array.isArray(matching.fuzzy) ||
        typeof matching.default_profile !== "string") {
      fail("dimensions.research_value.matching is incomplete");
    } else {
      const referenced = new Set<string>([
        matching.default_profile,
        ...matching.exact_categories,
        ...matching.fuzzy.map((f) => f?.profile),
      ]);
      for (const name of referenced) if (typeof name !== "string" || !dp[name])
        fail(`research_value matching references missing profile: ${String(name)}`);
      for (const f of matching.fuzzy) if (!Array.isArray(f?.category_contains) || f.category_contains.length === 0)
        fail("research_value fuzzy match requires non-empty category_contains");
    }
  }
  return { ok: errors.length === 0, errors };
}

const re = (pattern: string, flags = "g") => new RegExp(pattern, flags);

function ladderScore(ladder: { min_count: number; score: number }[], count: number): number {
  for (const step of ladder) if (count >= step.min_count) return step.score;
  return 0;
}

function matchProfile(category: string, cfg: RatingConfig): ProfileId {
  const rv = cfg.dimensions.research_value.matching;
  if (category && rv.exact_categories.includes(category)) return category as ProfileId;
  if (category) {
    const c = category.toLowerCase();
    for (const f of rv.fuzzy || []) {
      if (f.category_contains.some((k) => c.includes(k))) return f.profile as ProfileId;
    }
  }
  return rv.default_profile as ProfileId;
}

/**
 * @param title article title (only fast-reject + research value read it)
 * @param content article body (all other dimensions scan body only)
 * @param category domain category used for profile matching
 * @param cfg validated rating config (defaults to the shipped config; fail-closed)
 */
export function analyze(
  title: string,
  content: string,
  category: string,
  cfg: RatingConfig = RATING_CONFIG,
): AnalysisResult {
  const v = validateConfig(cfg);
  if (!v.ok) throw new Error(`config invalid: ${v.errors.join("; ")}`);

  title = typeof title === "string" ? title : "";
  content = typeof content === "string" ? content : "";

  // Step 0: fast reject (body < min length OR blacklisted title)
  if (content.length < cfg.fast_reject.min_body_length ||
      cfg.fast_reject.title_blacklist.some((w) => title.includes(w))) {
    return { score: 0, level: "C", max_score: cfg.max_score, fast_rejected: true, profile: null, details: {} as AnalysisDetails };
  }

  // Step 1: eight atomic dimensions
  const details: AnalysisDetails = {} as AnalysisDetails;

  const dl = cfg.dimensions.depth.ladder;
  let depthScore = 0, depthLabel = dl[dl.length - 1].label;
  for (const step of dl) {
    if (content.length >= step.min_chars) { depthScore = step.score; depthLabel = step.label; break; }
  }
  details.depth = { score: depthScore, max: cfg.dimensions.depth.max, chars: content.length, label: depthLabel };

  const di = cfg.dimensions.data_indicators;
  const dataCount = (content.match(re(di.pattern)) || []).length;
  details.data_indicators = { score: ladderScore(di.ladder, dataCount), max: di.max, count: dataCount };

  const dt = cfg.dimensions.domain_terms;
  const matchedTerms = dt.terms.filter((t) => content.includes(t));
  details.domain_terms = { score: ladderScore(dt.ladder, matchedTerms.length), max: dt.max, count: matchedTerms.length, matched: matchedTerms };

  const cit = cfg.dimensions.citations;
  let citScore = 0, citTier: string | null = null;
  for (const tier of cit.tiers) {
    if (new RegExp(tier.pattern).test(content)) {
      citScore = tier.score; citTier = tier.name; break; // tiers ordered highest-first; take highest hit
    }
  }
  details.citations = { score: citScore, max: cit.max, tier: citTier };

  const hd = cfg.dimensions.headings;
  const headingCount = (content.match(re(hd.pattern)) || []).length;
  details.headings = { score: ladderScore(hd.ladder, headingCount), max: hd.max, count: headingCount };

  const ls = cfg.dimensions.lists;
  const listCount = (content.match(re(ls.pattern)) || []).length;
  details.lists = { score: ladderScore(ls.ladder, listCount), max: ls.max, count: listCount };

  const cc = cfg.dimensions.conclusion;
  const conclusionHit = new RegExp(cc.pattern).test(content);
  details.conclusion = { score: conclusionHit ? cc.score : 0, max: cc.max, matched: conclusionHit };

  const profile = matchProfile(category, cfg);
  const kw = cfg.domain_profiles[profile].keywords;
  const text = title + content;
  const hit = (list: string[]) => list.some((k) => text.includes(k));
  let rvScore = 0;
  const tiers: AnalysisDetails["research_value"]["tiers"] = {};
  for (const tier of ["primary", "secondary", "tertiary", "research_weight_bonus"] as const) {
    const on = hit(kw[tier].list);
    if (on) rvScore += kw[tier].score;
    tiers[tier] = { hit: on, score: on ? kw[tier].score : 0 };
  }
  details.research_value = { score: rvScore, max: cfg.dimensions.research_value.max, tiers };

  // Step 2: additive total
  const score = Object.values(details).reduce((a, x) => a + x.score, 0);

  // Step 3: level mapping
  const lv = cfg.thresholds.levels;
  const level = score >= lv.S ? "S" : score >= lv.A ? "A" : score >= lv.B ? "B" : "C";

  return { score, level, max_score: cfg.max_score, fast_rejected: false, profile, details };
}
