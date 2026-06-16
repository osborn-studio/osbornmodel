import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";
export const pePortfolioTask: ResearchTask = {
  id: "pe-portfolio",
  label: "私募基金 Portfolio 统计",
  validateInput(): InputCheck { return { ok: false, error: "未实现" }; },
  async plan(_i, _d: PlanDeps): Promise<ResearchPlan> { return { units: [], report: { title: "", subtitle: "" } }; },
};
