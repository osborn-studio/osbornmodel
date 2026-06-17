import type { SectionPlan } from "../pipeline/sections";
import { parseJsonLoose } from "../pipeline/json";
import type { InputCheck, PlanDeps, ResearchPlan, ResearchTask } from "./types";

const DEFAULT_REGIONS = "澳洲、日本、韩国、东南亚、欧洲、中国、北美";

// PPTX 给定的 15 维标准调研提示词（对每个细分领域通用）。{regions} 运行时替换。
export const DIMENSIONS_15 = [
  "分区域市场规模（{regions}）",
  "行业年度复合增速、未来 3-5 年前景预测",
  "行业生命周期阶段（导入/成长/成熟/衰退）",
  "各区域产业政策、能耗/准入限制、区域特征",
  "赛道核心底层技术、迭代周期、下一代技术路线",
  "当前市场热点、政策催化题材",
  "行业核心壁垒（技术/资金/资质/渠道/资源）",
  "产业链价值分配、成本占比、毛利率区间",
  "供需格局、产能缺口/过剩周期",
  "头部厂商竞争格局、市占率排名",
  "对中游数据中心产业的正向/负向影响逻辑",
  "短期商业落地机会（项目、产品、服务）",
  "中长期投资机会（一级股权、二级标的、设备集采）",
  "行业核心风险点（价格周期、供给约束、政策、技术替代）",
  "关键跟踪高频数据指标（出货量、价格、资本开支、订单）",
];

interface Branch { tier: "上游" | "中游" | "下游"; name: string; detail: string }

// 数据中心内置产业链结构（PPTX 保真，10 个细分领域）
const DC_BRANCHES: Branch[] = [
  { tier: "上游", name: "IT核心硬件", detail: "服务器、CPU/GPU 芯片、存储设备/阵列、交换机/光模块/光纤" },
  { tier: "上游", name: "机房机电配套", detail: "UPS/储能/备用发电机、精密空调/液冷成套、机柜/消防/动环监控" },
  { tier: "上游", name: "基础资源与底层软件", detail: "土地、电力配额、运营商骨干带宽、虚拟化/网络安全/运维管理软件" },
  { tier: "中游", name: "工程服务", detail: "机房规划设计、EPC 总包、系统集成施工" },
  { tier: "中游", name: "IDC 运营主体", detail: "电信运营商自有 IDC、第三方中立 IDC、公有云自建智算中心" },
  { tier: "中游", name: "算力增值服务", detail: "机柜托管、GPU 算力租赁、运维外包、异地灾备" },
  { tier: "下游", name: "AI & 互联网", detail: "大模型研发、短视频、电商、网游、搜索平台" },
  { tier: "下游", name: "金融机构", detail: "银行、券商、量化交易、支付保险" },
  { tier: "下游", name: "政府与公共事业", detail: "政务云、能源电网、轨道交通、医疗影像、气象超算" },
  { tier: "下游", name: "实体数字化及其他", detail: "工业互联网、影视渲染、跨境企业、在线教育" },
];

function isDataCenter(industry: string): boolean {
  return /数据中心|算力|idc|data\s*center|datacenter/i.test(industry);
}

function dimBrief(industry: string, branch: Branch, regions: string): string {
  const dims = DIMENSIONS_15.map((d, i) => `${i + 1}. ${d.replace("{regions}", regions)}`).join("\n");
  return `针对「${industry}」产业链${branch.tier}的细分领域【${branch.name}】（含：${branch.detail}），逐项研究以下 15 个维度，给出有数据支撑的结论，缺数据处标注「待核实」：\n${dims}`;
}

function branchUnit(idx: number, industry: string, b: Branch, regions: string): SectionPlan {
  return {
    idx,
    title: `【${b.tier}】${b.name}`,
    brief: dimBrief(industry, b, regions),
    queries: [
      `${industry} ${b.name} 市场规模 增速`,
      `${industry} ${b.name} 竞争格局 龙头 市占率`,
      `${industry} ${b.name} 政策 供需 价格 风险`,
    ],
  };
}

async function decompose(industry: string, deps: PlanDeps): Promise<Branch[]> {
  try {
    const raw = await deps.primary.generate({
      system: "你是产业研究专家。只输出 JSON，不要其他文字。",
      prompt: `把「${industry}」产业链拆解为上游/中游/下游主要细分领域（每游 2-4 个，覆盖核心环节）。输出 JSON：{"branches":[{"tier":"上游或中游或下游","name":"细分领域名","detail":"该领域主要环节/产品"}]}`,
    });
    const parsed = parseJsonLoose<{ branches?: Branch[] }>(raw);
    const list = (parsed?.branches ?? []).filter(
      (b) => b && typeof b.name === "string" && ["上游", "中游", "下游"].includes(b.tier),
    );
    if (list.length) return list.map((b) => ({ tier: b.tier, name: b.name, detail: String(b.detail ?? "") }));
  } catch {
    /* 落到兜底 */
  }
  return DC_BRANCHES;
}

export const industryChainTask: ResearchTask = {
  id: "industry-chain",
  label: "产业链全景尽调",
  validateInput(input: unknown): InputCheck {
    const o = (input ?? {}) as Record<string, unknown>;
    const industry = typeof o.industry === "string" ? o.industry.trim() : "";
    if (!industry || industry.length > 80) return { ok: false, error: "industry 必填且不超过 80 字（如：数据中心）" };
    const regions = typeof o.regions === "string" && o.regions.trim() ? o.regions.trim() : DEFAULT_REGIONS;
    return { ok: true, value: { industry, regions } };
  },
  async plan(input, deps): Promise<ResearchPlan> {
    const industry = String(input.industry);
    const regions = String(input.regions ?? DEFAULT_REGIONS);
    const branches = isDataCenter(industry) ? DC_BRANCHES : await decompose(industry, deps);
    const units: SectionPlan[] = [
      {
        idx: 1,
        title: "产业链全景概述",
        brief: `概述「${industry}」产业链的上中下游结构与整体逻辑，列出各环节关键细分领域，说明产业链价值分配与当前所处周期。研究区域：${regions}。`,
        queries: [`${industry} 产业链 上下游 全景`, `${industry} 产业链 价值分配 龙头`],
      },
      ...branches.map((b, i) => branchUnit(i + 2, industry, b, regions)),
    ];
    return {
      units,
      report: {
        title: `${industry} · 产业链全景尽调`,
        subtitle: `上中下游 ${branches.length} 个细分领域 × 15 维度`,
        notices: ["对每个细分领域按 15 维标准框架研究；标注「待核实/低置信/数据冲突」处请人工复核后用于投资决策。"],
      },
    };
  },
};
