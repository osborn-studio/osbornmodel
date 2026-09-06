import { diligenceTask } from "./diligence";
import { icMemoTask } from "./ic-memo";
import { industryChainTask } from "./industry-chain";
import { investorTrackingTask } from "./investor-tracking";
import { maScanTask } from "./ma-scan";
import { pePortfolioTask } from "./pe-portfolio";
import type { ResearchTask } from "./types";
import { getFinanceTask } from "./finance-lab-v2";

const TASKS: Record<string, ResearchTask> = {
  [diligenceTask.id]: diligenceTask,
  [icMemoTask.id]: icMemoTask,
  [industryChainTask.id]: industryChainTask,
  [investorTrackingTask.id]: investorTrackingTask,
  [maScanTask.id]: maScanTask,
  [pePortfolioTask.id]: pePortfolioTask,
};

export function getTask(id: string): ResearchTask | undefined {
  return Object.hasOwn(TASKS, id) ? TASKS[id] : getFinanceTask(id);
}
export function listTasks(): { id: string; label: string }[] {
  return Object.values(TASKS).map((t) => ({ id: t.id, label: t.label }));
}
