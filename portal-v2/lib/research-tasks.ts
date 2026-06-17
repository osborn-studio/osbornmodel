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
  "industry-chain": {
    id: "industry-chain",
    title: "产业链全景尽调",
    kicker: "产业链尽调",
    intro: "输入行业（如数据中心），研究 Agent 拆解上中下游细分领域，对每个细分领域按 15 维标准框架（分区域市场规模/增速/政策/技术/壁垒/竞争/供需/机会/风险/跟踪指标）联网研究并交叉校验，输出产业链全景报告。注：细分领域多、单次约需数分钟。",
    fields: [
      { name: "industry", label: "行业名 *", placeholder: "数据中心", type: "text", required: true },
      { name: "regions", label: "研究区域（选填，默认 7 区）", placeholder: "中国、北美、东南亚", type: "text" },
    ],
    buildInput: (f) => ({ industry: f.industry, regions: f.regions || undefined }),
  },
  "ic-memo": {
    id: "ic-memo",
    title: "投资上会报告",
    kicker: "上会报告",
    intro: "输入公司/项目名（可附交易背景与条款），研究 Agent 按 8 段标准上会框架（项目概述/交易结构/行业/标的/财务估值/亮点协同/风险缓释/投资建议与退出）联网研究并交叉校验，输出投委会决策用上会材料初稿。",
    fields: [
      { name: "target", label: "公司/项目名 *", placeholder: "如：某数据中心项目", type: "text", required: true },
      { name: "dealContext", label: "交易背景（选填）", placeholder: "对价/估值/股权比例/交易方式等", type: "textarea" },
    ],
    buildInput: (f) => ({ target: f.target, dealContext: f.dealContext || undefined }),
  },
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
