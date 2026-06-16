import type { SectionPlan } from "../pipeline/sections";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

export const pePortfolioTask: ResearchTask = {
  id: "pe-portfolio",
  label: "私募基金 Portfolio 统计",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const fund = typeof o.fund === "string" ? o.fund.trim() : "";
    if (!fund || fund.length > 100) return { ok: false, error: "fund 必填且不超过 100 字（基金/机构名）" };
    return { ok: true, value: { fund } };
  },
  async plan(input, _deps: PlanDeps): Promise<ResearchPlan> {
    const fund = String(input.fund);
    const units: SectionPlan[] = [
      {
        idx: 1,
        title: "基金与组合概览",
        brief: `介绍「${fund}」的基本情况、投资策略与重点行业，并概述其已知投资组合（Portfolio）的整体规模与分布。`,
        queries: [`${fund} 投资组合 portfolio`, `${fund} 投资策略 重点行业`],
      },
      {
        idx: 2,
        title: "主要被投/收购项目明细",
        brief: `逐个列出「${fund}」主要投资或收购的企业（Portfolio 公司），每个给出：投资/收购时间、背景、交易价格或估值、标的公司的财务表现与经营近况。`,
        queries: [`${fund} 投资 企业 列表`, `${fund} 收购 估值 交易`, `${fund} 被投企业 财务`],
      },
      {
        idx: 3,
        title: "近期动态与退出",
        brief: `检索「${fund}」近期的新增投资、增资、退出（IPO/并购退出）、市场拓展与投资成果。`,
        queries: [`${fund} 近期 投资 退出`, `${fund} IPO 退出 回报`],
      },
    ];
    return { units, report: { title: `私募基金 Portfolio · ${fund}`, subtitle: "组合概览 + 项目明细 + 近期动态", notices: [] } };
  },
};
