import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";
export const investorTrackingTask: ResearchTask = {
  id: "investor-tracking",
  label: "投资人 & LP 动向追踪",
  validateInput(): InputCheck { return { ok: false, error: "未实现" }; },
  async plan(_i, _d: PlanDeps): Promise<ResearchPlan> { return { units: [], report: { title: "", subtitle: "" } }; },
};
