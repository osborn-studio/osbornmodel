export interface ReviewInput {
  text: string;
  rating?: number;
  date?: string;
}

export type ReviewSentiment = "positive" | "neutral" | "negative" | "mixed";
export type ReviewSeverity = "high" | "medium" | "low";

export interface ReviewAnalysis {
  productName: string;
  metrics: {
    totalReviews: number;
    ratedReviews: number;
    averageRating: number | null;
    positiveRatingShare: number | null;
    negativeRatingShare: number | null;
  };
  executiveSummary: string;
  dominantSentiment: ReviewSentiment;
  dimensions: Array<{
    key: string;
    label: string;
    category: string;
    signals: string[];
    confidence: number;
    evidence: string[];
  }>;
  themes: Array<{ name: string; mentions: number; sentiment: ReviewSentiment; evidence: string[] }>;
  strengths: Array<{ name: string; mentions: number; evidence: string[]; implication: string }>;
  painPoints: Array<{ name: string; severity: ReviewSeverity; mentions: number; evidence: string[]; action: string }>;
  personas: Array<{ name: string; sharePct: number; needs: string[]; evidence: string[] }>;
  anomalies: Array<{ type: string; severity: ReviewSeverity; title: string; evidence: string[]; action: string }>;
  actions: Array<{ priority: "P0" | "P1" | "P2"; title: string; rationale: string; impact: string }>;
}
