import type { SectionPlan } from "../pipeline/sections";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

function parseNames(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean);
  if (typeof raw === "string") return raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return [];
}

export const investorTrackingTask: ResearchTask = {
  id: "investor-tracking",
  label: "投资人 & LP 动向追踪",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const names = parseNames(o.names);
    if (names.length === 0) return { ok: false, error: "请至少录入 1 个投资人/LP（每行一个）" };
    if (names.length > 20) return { ok: false, error: "单次最多追踪 20 个对象" };
    const period = typeof o.period === "string" && o.period.trim() ? o.period.trim().slice(0, 50) : "近一个月";
    return { ok: true, value: { names, period } };
  },
  async plan(input, _deps: PlanDeps): Promise<ResearchPlan> {
    const names = (input.names as string[]);
    const period = String(input.period ?? "近一个月");
    const units: SectionPlan[] = names.map((name, i) => ({
      idx: i + 1,
      title: name,
      brief: `追踪「${name}」${period}的最新动态：新增投资/出资、市场拓展、撤资或退出、投资成果、对外公开表态与战略变化。逐条列出并标注时间与来源。`,
      queries: [`${name} ${period} 投资 动态`, `${name} 出资 LP 新闻`, `${name} 退出 募资`],
    }));
    return {
      units,
      report: { title: "投资人 & LP 动向追踪", subtitle: `${names.length} 个对象 · ${period}`, notices: [] },
    };
  },
};
