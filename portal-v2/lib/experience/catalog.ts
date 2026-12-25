import { HUB_ROUTE } from "@/lib/hub-routes";
import { APP_RUNTIME } from "@/lib/app-runtime";
import { LAB_SKILLS } from "@/lib/finance-lab/catalog";
import { extendedSkill } from "@/lib/finance-lab-v2/catalog";

export const CATEGORIES = [
  {
    id: "finance",
    title: "财务分析",
    description: "读懂财报，检验经营假设",
    symbol: "≋",
  },
  {
    id: "valuation",
    title: "估值与投资",
    description: "让判断经得起数字检验",
    symbol: "↗",
  },
  {
    id: "research",
    title: "公司与行业",
    description: "把材料变成有据可查的研究",
    symbol: "⌕",
  },
  {
    id: "property",
    title: "地产与基建",
    description: "从开发假设到投资回报",
    symbol: "▥",
  },
  {
    id: "content",
    title: "内容与表达",
    description: "评估内容，组织清晰的表达",
    symbol: "¶",
  },
  {
    id: "operations",
    title: "经营与市场",
    description: "整理观察，比较变化",
    symbol: "⌁",
  },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];
export type SkillExperience = {
  id: string;
  title: string;
  description: string;
  category: CategoryId;
  route: string;
  input: string;
  output: string;
  dataNote: string;
  family: "standalone" | "finance";
  access: { kind: "session" | "model" | "atomic-model" | "skill"; id: string };
  requiredFlags: string[];
};
type Baseline = [
  string,
  string,
  CategoryId,
  string,
  string,
  string,
  SkillExperience["access"]["kind"],
  string?,
];
const baseline: Baseline[] = [
  [
    "content.article-quality-analyzer",
    "文章质量检查",
    "content",
    "找出文章的结构、论据与表达短板，逐项查看规则命中。",
    "一段文章与内容领域",
    "分项检查、命中依据与改进线索",
    "session",
  ],
  [
    "ecommerce.review-analyzer",
    "用户评论分析",
    "content",
    "从评论中整理用户关心什么、哪里不满意，以及可以改进什么。",
    "评论文本或示例评论",
    "主题归纳与改进建议",
    "session",
  ],
  [
    "deck.project-pitch",
    "项目介绍演示",
    "content",
    "把零散项目资料整理成可以讲清楚的演示稿。",
    "项目资料与希望强调的内容",
    "幻灯片草稿与可打印预览",
    "model",
    "pitch",
  ],
  [
    "equity.valuation-model-core",
    "企业估值测算",
    "valuation",
    "逐项调整经营和融资假设，核对估值、现金流与敏感性。",
    "历史数据与预测假设",
    "估值、现金流与校验明细",
    "atomic-model",
    "valuation-model-core",
  ],
  [
    "equity.blth-dcf",
    "百利天恒估值 · BLTH",
    "valuation",
    "围绕固定公司模型，比较业务假设对每股价值的影响。",
    "公司模型假设",
    "情景估值与敏感性",
    "atomic-model",
    "blth-dcf",
  ],
  [
    "equity.cxmt-double-band",
    "存储产业估值 · CXMT",
    "valuation",
    "在公司专属模型中核对产能、价格和双轨估值。",
    "产能与价格等模型假设",
    "估值区间与来源核查",
    "atomic-model",
    "cxmt-double-band",
  ],
  [
    "investment.buffett-system-flow",
    "价值投资判断",
    "valuation",
    "沿业务、竞争优势和风险逐步整理投资判断，再进入测算。",
    "公司事实与判断依据",
    "判断记录与后续研究路径",
    "skill",
  ],
  [
    "equity.generic-dcf",
    "资料驱动 DCF",
    "valuation",
    "从公司资料起草估值假设，人工核对后再重算。",
    "公司资料和估值要求",
    "估值草稿与可修改假设",
    "model",
    "dcf",
  ],
  [
    "re.mixeduse-dev-underwriting",
    "综合开发测算",
    "property",
    "比较建设、销售与融资假设对项目回报的影响。",
    "开发成本、销售和融资参数",
    "现金流、IRR 与利润分配",
    "model",
    "msm",
  ],
  [
    "re.income-hold-underwriting",
    "持有型物业测算",
    "property",
    "检验租金、空置、融资与退出对持有收益的影响。",
    "物业运营与退出假设",
    "收益、现金流与股本倍数",
    "model",
    "income-hold",
  ],
  [
    "re.logistics-dev-underwriting",
    "物流地产开发",
    "property",
    "串联开发投入、出租爬坡与退出价格。",
    "开发与租赁假设",
    "项目回报与退出估值",
    "model",
    "logistics-dev-core",
  ],
  [
    "re.datacenter-idc-underwriting",
    "数据中心承销",
    "property",
    "评估数据中心建设、上架与运营的投资回报。",
    "建设、容量与运营参数",
    "收益率与项目现金流",
    "model",
    "dc-idc",
  ],
  [
    "re.dc-platform-model",
    "数据中心分期开发",
    "property",
    "按开发期比较容量、投入、爬坡与合并回报。",
    "各期容量和资本投入",
    "分期经济性与合并回报",
    "model",
    "dc-platform",
  ],
  [
    "research.company-diligence",
    "公司尽调初稿",
    "research",
    "沿业务、行业、竞争与股东结构组织公司尽调。",
    "公司名称与研究要求",
    "有来源的报告草稿",
    "session",
  ],
  [
    "research.ic-memo",
    "投资备忘录",
    "research",
    "围绕投资问题、证据与风险组织备忘录草稿。",
    "公司和投资背景",
    "投资备忘录草稿",
    "session",
  ],
  [
    "research.industry-chain-diligence",
    "产业链尽调",
    "research",
    "梳理产业节点、供需约束与需要继续确认的问题。",
    "产业范围与研究问题",
    "产业链研究草稿",
    "session",
  ],
  [
    "research.investor-lp-tracking",
    "投资机构研究",
    "research",
    "整理机构背景、投资方向与公开信息。",
    "投资机构与研究范围",
    "机构研究草稿",
    "session",
  ],
  [
    "research.ma-scan",
    "并购线索研究",
    "research",
    "围绕给定范围整理公开并购线索与核查方向。",
    "行业或目标范围",
    "并购研究草稿",
    "session",
  ],
  [
    "research.pe-portfolio",
    "PE 项目组合研究",
    "research",
    "按给定项目范围组织组合层面的研究材料。",
    "项目组合与分析要求",
    "组合研究草稿",
    "session",
  ],
  [
    "osborn-pa.osborn-pa-team",
    "Osborn PA 团队助手",
    "operations",
    "用虚构团队的数据练习查日程、分配任务和跟进目标，看看助手何时会先征求同意。",
    "示例请求或 ospa 命令",
    "执行步骤、助手回复与数据变化",
    "session",
  ],
  [
    "dashboard.market-tracking",
    "市场观察看板",
    "operations",
    "在当前浏览器整理市场观察，比较关注指标。",
    "手工录入的市场观察",
    "可持续编辑的本地看板",
    "session",
  ],
  [
    "dashboard.asset-operations",
    "资产运营看板",
    "operations",
    "将运营指标放在同一视图中进行比较。",
    "手工录入的运营指标",
    "保存在当前浏览器的看板",
    "session",
  ],
  [
    "signals.group-effect-ledger",
    "集团效应台账",
    "operations",
    "整理给定股票信号，核对分组和规则触发。",
    "信号记录与分组规则",
    "信号台账与规则汇总",
    "model",
    "signals",
  ],
];
const financeCategory: Record<string, CategoryId> = {
  statements: "finance",
  valuation: "valuation",
  portfolio: "valuation",
  company: "research",
  data: "operations",
};
export const SKILL_EXPERIENCES: SkillExperience[] = [
  ...baseline.map(
    ([id, title, category, description, input, output, kind, resource]) => ({
      id,
      title,
      category,
      description,
      input,
      output,
      route: HUB_ROUTE[id],
      family: "standalone" as const,
      access: { kind, id: resource ?? id },
      requiredFlags: APP_RUNTIME[id]?.requiredFlags ?? [],
      dataNote:
        APP_RUNTIME[id]?.kind === "browser-compute"
          ? APP_RUNTIME[id].dataMode === "manual-browser-storage"
            ? "资料保存在当前浏览器，未同步至云端。"
            : APP_RUNTIME[id].dataMode === "fictional-demo"
              ? "演示数据仅在当前页面有效，刷新后重置。"
              : "在当前浏览器处理；请导出需要保留的结果。"
          : APP_RUNTIME[id]?.kind === "cloud-research" ||
              APP_RUNTIME[id]?.kind === "cloud-generation"
            ? "需要云端生成。内容为待核查草稿，请检查来源与结论。"
            : "计算与保存状态以实际返回结果为准。",
    }),
  ),
  ...LAB_SKILLS.map((s) => ({
    id: s.id,
    title: s.title,
    description: extendedSkill(s.id)?.purpose ?? s.useCase,
    category: financeCategory[s.group],
    route: `/playground/${s.id}`,
    family: "finance" as const,
    access: { kind: "skill" as const, id: s.id },
    requiredFlags: [],
    input:
      extendedSkill(s.id)?.kind === "research"
        ? "带日期与来源的材料"
        : "教学样例或自己的业务数据",
    output:
      extendedSkill(s.id)?.kind === "research"
        ? "有证据引用的研究草稿"
        : "可核查的结果、来源与运行记录",
    dataNote: extendedSkill(s.id)?.boundary ?? s.limitation,
  })),
];
export const experienceById = (id: string) =>
  SKILL_EXPERIENCES.find((s) => s.id === id);
export const experienceForPath = (path: string) =>
  SKILL_EXPERIENCES.find((s) => s.route === path);
export function skillDestination(id: string): string | undefined {
  if (id === "equity.auditable-valuation-workbench")
    return "/?category=valuation";
  return experienceById(id)?.route;
}
export function financeDestination(skill: unknown, runId?: unknown): string {
  const entry = typeof skill === "string" ? experienceById(skill) : undefined;
  if (!entry || entry.family !== "finance") return "/?category=finance";
  const suffix =
    typeof runId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      runId,
    )
      ? `?runId=${encodeURIComponent(runId)}`
      : "";
  return entry.route + suffix;
}
