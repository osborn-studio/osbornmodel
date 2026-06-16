import { resolveEntity } from "../pipeline/entity";
import { buildPlan } from "../pipeline/sections";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

export const diligenceTask: ResearchTask = {
  id: "diligence",
  label: "公司智能尽调",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const company = typeof o.company === "string" ? o.company.trim() : "";
    if (!company || company.length > 100) return { ok: false, error: "company 必填且不超过 100 字" };
    const notes = typeof o.notes === "string" ? o.notes.slice(0, 2000) : undefined;
    return { ok: true, value: { company, notes } };
  },
  async plan(input, deps: PlanDeps): Promise<ResearchPlan> {
    const company = String(input.company);
    const notes = input.notes ? String(input.notes) : undefined;
    const entity = await resolveEntity(company, notes, deps.primary, deps.search);
    const units = buildPlan(entity.canonicalName, entity.isManufacturing);
    const subtitleBits = [entity.summary, entity.ticker, entity.website].filter(Boolean) as string[];
    const notices = entity.ambiguous && entity.note ? [`主体歧义：${entity.note}`] : [];
    return {
      units,
      report: { title: entity.canonicalName, subtitle: subtitleBits.join(" · "), notices },
    };
  },
};
