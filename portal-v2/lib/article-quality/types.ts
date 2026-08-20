// Type contract for the deterministic 8-dimension / 110-point article
// quality engine. Scoring parity: osborn-skill-catalog
// skills/content/article-quality-analyzer (engine.mjs + rating-config.json).

export type ProfileId =
  | "finance"
  | "biopharma"
  | "technology"
  | "socio-political"
  | "linguistics"
  | "mindset";

export interface LadderStep {
  min_count: number;
  score: number;
}

export interface DepthStep {
  min_chars: number;
  score: number;
  label: string;
}

export interface KeywordTier {
  list: string[];
  score: number;
}

export interface DomainProfile {
  _derivation?: string;
  source_weight_bonus?: number;
  keywords: Record<"primary" | "secondary" | "tertiary" | "research_weight_bonus", KeywordTier>;
}

export interface RatingConfig {
  config_version: string;
  framework: string;
  provenance: Record<string, string>;
  max_score: number;
  fast_reject: { min_body_length: number; title_blacklist: string[] };
  thresholds: { levels: { S: number; A: number; B: number }; below: string };
  dimensions: {
    depth: { max: number; ladder: DepthStep[] };
    data_indicators: { max: number; pattern: string; ladder: LadderStep[] };
    domain_terms: { max: number; terms: string[]; ladder: LadderStep[] };
    citations: { max: number; tiers: { name: string; pattern: string; score: number }[] };
    headings: { max: number; pattern: string; ladder: LadderStep[] };
    lists: { max: number; pattern: string; ladder: LadderStep[] };
    conclusion: { max: number; pattern: string; score: number };
    research_value: {
      max: number;
      matching: {
        exact_categories: string[];
        fuzzy: { category_contains: string[]; profile: string }[];
        default_profile: string;
      };
    };
  };
  domain_profiles: Record<string, DomainProfile>;
}

export type DimensionId =
  | "depth"
  | "data_indicators"
  | "domain_terms"
  | "citations"
  | "headings"
  | "lists"
  | "conclusion"
  | "research_value";

export interface AnalysisDetails {
  depth: { score: number; max: number; chars: number; label: string };
  data_indicators: { score: number; max: number; count: number };
  domain_terms: { score: number; max: number; count: number; matched: string[] };
  citations: { score: number; max: number; tier: string | null };
  headings: { score: number; max: number; count: number };
  lists: { score: number; max: number; count: number };
  conclusion: { score: number; max: number; matched: boolean };
  research_value: {
    score: number;
    max: number;
    tiers: Record<string, { hit: boolean; score: number }>;
  };
}

export interface AnalysisResult {
  score: number;
  level: string;
  max_score: number;
  fast_rejected: boolean;
  profile: ProfileId | null;
  // Empty object on fast-reject; all eight dimensions otherwise.
  details: AnalysisDetails;
}
