import type { LlmProvider, SearchProvider } from "../providers/types";
import type { SectionPlan } from "../pipeline/sections";

export interface PlanDeps {
  primary: LlmProvider;
  verifier: LlmProvider;
  search: SearchProvider | undefined;
}

export interface ResearchPlan {
  units: SectionPlan[];
  report: { title: string; subtitle: string; notices?: string[] };
}

export type InputCheck = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

export interface ResearchTask {
  id: string;
  label: string;
  validateInput(input: unknown): InputCheck;
  plan(input: Record<string, unknown>, deps: PlanDeps): Promise<ResearchPlan>;
}
