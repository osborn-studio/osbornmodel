// Deterministic demo articles for sample loading. Bodies are built with a
// stable repeating filler so each sample clears the 5000-char depth tier.
import type { ProfileId } from "./types";

interface SampleSpec {
  title: string;
  primary: string[];
  secondary: string;
  tertiary: string;
  opener: string;
}

const SPECS: Record<ProfileId, SampleSpec> = {
  finance: {
    title: "投资估值财务分析策略研报",
    primary: ["投资", "估值", "财务", "分析", "策略", "研报"],
    secondary: "市场竞争格局与趋势",
    tertiary: "数据统计增长规模",
    opener: "本研报从估值与财务角度对行业进行系统分析。",
  },
  biopharma: {
    title: "临床靶点药物管线深度分析",
    primary: ["临床", "靶点", "FDA", "Phase", "NDA", "药物"],
    secondary: "管线适应症疗效与安全性",
    tertiary: "患者试验医学疾病",
    opener: "本文系统梳理在研管线的临床数据与注册路径。",
  },
  technology: {
    title: "技术架构算法工程系统解析",
    primary: ["技术", "架构", "算法", "代码", "工程", "系统"],
    secondary: "性能部署平台协议",
    tertiary: "数据模型API与AI",
    opener: "本文解析核心架构与算法取舍的工程决策。",
  },
  "socio-political": {
    title: "政策制度治理社会分析",
    primary: ["政策", "制度", "治理", "社会", "国际"],
    secondary: "法律监管改革与外交",
    tertiary: "人口民意经济文化",
    opener: "本文从制度与治理视角分析政策演变。",
  },
  linguistics: {
    title: "语法语义语用句法研究",
    primary: ["语法", "语义", "语用", "句法", "词汇"],
    secondary: "语料话语方言习得",
    tertiary: "语言文本翻译语篇",
    opener: "本文基于语料证据讨论句法与语义界面。",
  },
  mindset: {
    title: "提问思维认知逻辑框架",
    primary: ["提问", "思维", "思考", "认知", "逻辑", "模型", "框架"],
    secondary: "反思批判推理心智",
    tertiary: "学习方法洞察决策",
    opener: "本文以苏格拉底式提问展开认知框架的思考。",
  },
};

function buildBody(spec: SampleSpec): string {
  const lines: string[] = [spec.opener];
  lines.push(`来源：公开研究与作者整理；根据数据显示，行业规模同比增长 12.5%。`);
  lines.push(`一、${spec.primary[0]}环境分析`);
  lines.push(`- 关键要点一：${spec.secondary}的量化指标达到 32%。`);
  lines.push(`- 关键要点二：${spec.tertiary}相关的数据为 ¥4500万。`);
  lines.push(`- 关键要点三：核心指标 ROI 15.8%，TAM 约 $1.2亿。`);
  lines.push(`二、${spec.primary[1]}方法与证据`);
  lines.push(`- 方法要点：结合 ${spec.primary.slice(2, 5).join("、")} 交叉验证。`);
  lines.push(`- 证据要点：样本量 1200，置信度 95%。`);
  lines.push(`三、结论与建议`);
  lines.push(`综上，建议持续跟踪 ${spec.secondary}，并展望下一阶段的 ${spec.tertiary}。`);
  let filler = "";
  while (filler.length < 5000) {
    filler += `在${spec.secondary}背景下，${spec.tertiary}呈现结构性变化，${spec.primary[0]}与${spec.primary[1]}的组合决定了长期回报曲线 8.6%。`;
  }
  return lines.join("\n") + "\n" + filler;
}

export const SAMPLES: Record<ProfileId, { title: string; body: string }> = Object.fromEntries(
  (Object.keys(SPECS) as ProfileId[]).map((id) => [id, { title: SPECS[id].title, body: buildBody(SPECS[id]) }]),
) as Record<ProfileId, { title: string; body: string }>;
