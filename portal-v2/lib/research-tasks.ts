export interface TaskField {
  name: string;
  label: string;
  placeholder: string;
  type: "text" | "textarea";
  required?: boolean;
}
export interface TaskConfig {
  id: string;
  title: string;
  kicker: string;
  intro: string;
  fields: TaskField[];
  /** 从表单值组装后端 input */
  buildInput: (form: Record<string, string>) => Record<string, unknown>;
}

export const RESEARCH_TASKS: Record<string, TaskConfig> = {
  "investor-tracking": {
    id: "investor-tracking",
    title: "投资人 & LP 动向追踪",
    kicker: "动向追踪",
    intro: "录入投资人/LP 名录（每行一个），研究 Agent 定期联网检索其新增投资、市场拓展、撤资与投资成果，交叉校验后输出动态汇总报告。",
    fields: [
      { name: "names", label: "名录（每行一个）*", placeholder: "红杉中国\n高瓴资本\nIDG资本", type: "textarea", required: true },
      { name: "period", label: "追踪周期（选填）", placeholder: "近一个月", type: "text" },
    ],
    buildInput: (f) => ({ names: f.names, period: f.period || undefined }),
  },
  "ma-scan": {
    id: "ma-scan",
    title: "投资并购事项追踪",
    kicker: "并购抓取",
    intro: "输入行业 / 企业 / 产品关键词，研究 Agent 抓取已发生的并购投资事项（买卖方/标的/对价/估值/方案）与潜在并购意向，交叉校验后输出汇报。",
    fields: [
      { name: "keyword", label: "关键词（行业/企业/产品）*", placeholder: "锂电池", type: "text", required: true },
    ],
    buildInput: (f) => ({ keyword: f.keyword }),
  },
  "pe-portfolio": {
    id: "pe-portfolio",
    title: "私募基金 Portfolio 统计",
    kicker: "组合统计",
    intro: "输入基金 / 机构名，研究 Agent 梳理其投资组合（被投/收购企业的时间、背景、价格、财务表现）与近期动态，交叉校验后输出报告。",
    fields: [
      { name: "fund", label: "基金 / 机构名 *", placeholder: "高瓴资本", type: "text", required: true },
    ],
    buildInput: (f) => ({ fund: f.fund }),
  },
};
