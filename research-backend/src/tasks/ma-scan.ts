import type { SectionPlan } from "../pipeline/sections";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

export const maScanTask: ResearchTask = {
  id: "ma-scan",
  label: "投资并购事项追踪",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const keyword = typeof o.keyword === "string" ? o.keyword.trim() : "";
    if (!keyword || keyword.length > 100) return { ok: false, error: "keyword 必填且不超过 100 字（行业/企业/产品）" };
    return { ok: true, value: { keyword } };
  },
  async plan(input, _deps: PlanDeps): Promise<ResearchPlan> {
    const kw = String(input.keyword);
    const units: SectionPlan[] = [
      {
        idx: 1,
        title: "已发生并购/投资事项",
        brief: `检索与「${kw}」相关、已公告或已完成的并购/投资交易，逐笔列出：卖方、买方(或投资方)、标的公司、交易时间、收购/投资比例、交易对价及估值（市盈率/EV-EBITDA/市销率，或对价与标的财务数据）、交易方案与交易过程。`,
        queries: [`${kw} 并购 收购 交易`, `${kw} 投资 估值 对价`, `${kw} 收购 公告`],
      },
      {
        idx: 2,
        title: "并购意向与潜在买家",
        brief: `检索对「${kw}」（该行业或产品）曾公开表达过收购/投资意向或兴趣的企业，列出企业名称、表达意向的时间与背景、相关表态出处。`,
        queries: [`${kw} 拟收购 意向`, `${kw} 有意 投资 布局`, `${kw} 战略 并购 计划`],
      },
    ];
    return { units, report: { title: `投资并购事项追踪 · ${kw}`, subtitle: "已发生事项 + 并购意向", notices: [] } };
  },
};
