import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";
export const maScanTask: ResearchTask = {
  id: "ma-scan",
  label: "投资并购事项追踪",
  validateInput(): InputCheck { return { ok: false, error: "未实现" }; },
  async plan(_i, _d: PlanDeps): Promise<ResearchPlan> { return { units: [], report: { title: "", subtitle: "" } }; },
};
