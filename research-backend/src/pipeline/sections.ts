export interface SectionTemplate {
  idx: number;
  title: string;
  focus: string;
  manufacturingExtra?: string;
  queries: (company: string) => string[];
}

export interface SectionPlan {
  idx: number;
  title: string;
  brief: string;
  queries: string[];
}

export const SECTION_TEMPLATES: SectionTemplate[] = [
  {
    idx: 1,
    title: "所在行业",
    focus: "分析公司所在行业的现有规模与未来预测规模、相关支持性与限制性政策、最新行业趋势。",
    manufacturingExtra:
      "该公司涉及制造业：补充统计中国及全球产能、已投产规模、产能利用率；分析供给量与需求量，判断未来市场供大于求还是供小于求，以及产品价格走势。",
    queries: (c) => [`${c} 所在行业 市场规模 预测 趋势`, `${c} 行业 政策 产能 供需 价格`],
  },
  {
    idx: 2,
    title: "市场竞争格局与竞争对手",
    focus: "梳理市场竞争格局，列出主要竞争对手并分析各自优劣势。",
    queries: (c) => [`${c} 竞争对手 市场份额`, `${c} 行业 竞争格局 对比`],
  },
  {
    idx: 3,
    title: "业务模式、产品及特点",
    focus: "说明公司的业务模式、主要产品/服务介绍及其特点与差异化。",
    queries: (c) => [`${c} 业务模式 主营业务`, `${c} 产品 介绍 特点`],
  },
  {
    idx: 4,
    title: "主要客户",
    focus: "列出主要客户及客户集中度，说明客户关系与依赖风险。",
    queries: (c) => [`${c} 主要客户 大客户`, `${c} 客户集中度`],
  },
  {
    idx: 5,
    title: "战略合作伙伴",
    focus: "梳理战略合作伙伴及合作内容（合资、联盟、长期协议等）。",
    queries: (c) => [`${c} 战略合作 合作伙伴`, `${c} 合资 联盟 协议`],
  },
  {
    idx: 6,
    title: "主要供应商与供应链",
    focus:
      "列出主要供应商及其供应的主要产品；分析供应链中主要产品各自所占成本比例、市场供求关系、价格走势、技术难易程度、是否存在瓶颈。",
    queries: (c) => [`${c} 供应商 供应链`, `${c} 原材料 成本 占比 瓶颈`],
  },
  {
    idx: 7,
    title: "主要股东情况",
    focus: "列出主要股东名字；调查股东财务状况、信用情况、是否有监管处罚及各类负面新闻。",
    queries: (c) => [`${c} 股东 股权结构`, `${c} 股东 处罚 负面 新闻`],
  },
];

export function buildPlan(company: string, isManufacturing: boolean): SectionPlan[] {
  return SECTION_TEMPLATES.map((t) => ({
    idx: t.idx,
    title: t.title,
    brief: t.focus + (isManufacturing && t.manufacturingExtra ? `\n${t.manufacturingExtra}` : ""),
    queries: t.queries(company),
  }));
}
