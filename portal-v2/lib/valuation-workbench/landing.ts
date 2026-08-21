/**
 * WP-30/31/33：统一估值工作台 landing 的纯元数据模块。
 *
 * 边界：
 *   * 本模块只有展示文案与路由映射，绝不 import 数值公式 / Buffett 内核 —— landing
 *     是注册表驱动的索引与审计聚合说明，不是第五个计算引擎。
 *   * 卡片条目唯一来源是 lib/playground/registry 的 PLAYGROUNDS（恰好四个原子
 *     Skill 卡片）；本模块只按 skillId 附加文案与展示版本。
 *   * 展示 Skill 版本对齐目标 Catalog 版本（Buffett/Core/CXMT 0.1.0、BLTH 0.2.0、
 *     组合 Skill 0.2.0）；engine 版本/digest 仍取自已验收 manifest/release。
 */
import {
  BLTH_DCF_SKILL_ID,
  BUFFETT_SYSTEM_FLOW_SKILL_ID,
  CXMT_DOUBLE_BAND_SKILL_ID,
  VALUATION_MODEL_CORE_SKILL_ID,
  listPlaygrounds,
  type PlaygroundDefinition,
} from "@/lib/playground/registry";

export const COMPOSITE_SKILL_ID = "equity.auditable-valuation-workbench" as const;
export const COMPOSITE_SKILL_VERSION = "0.2.0";

/** 目标 Catalog 的 Skill 展示版本（仅展示；engine 版本/digest 来自 registry）。 */
export const LANDING_SKILL_VERSIONS: Record<string, string> = {
  [BUFFETT_SYSTEM_FLOW_SKILL_ID]: "0.1.0",
  [VALUATION_MODEL_CORE_SKILL_ID]: "0.1.0",
  [CXMT_DOUBLE_BAND_SKILL_ID]: "0.1.0",
  [BLTH_DCF_SKILL_ID]: "0.2.0",
};

/** research → gate → 模型选择 → run → checks → report 的统一流程说明。 */
export const LANDING_FLOW_STEPS = [
  { key: "research", title: "研究", description: "登记研究目标、范围与证据（含已知局限）。" },
  { key: "gate", title: "门禁", description: "Triple Gate / Buffett 断路器先于计算裁决输入完备性。" },
  { key: "select", title: "模型选择", description: "从四个原子 Skill 中选择适用的估值引擎。" },
  { key: "run", title: "运行", description: "在对应专属工作台内执行确定性服务端计算。" },
  { key: "checks", title: "检查", description: "来源、交叉字段与审计检查逐项落地并留痕。" },
  { key: "report", title: "报告", description: "生成可重放、带版本与证据哈希的审计报告。" },
] as const;

/** 组合 Skill 的定位说明：路由 / 审计聚合，本身不含任何公式。 */
export const COMPOSITE_NO_FORMULA_STATEMENT =
  "equity.auditable-valuation-workbench 是路由与审计聚合器：它把研究、门禁、模型运行、检查与报告串联成可审计链路，本身不实现任何估值公式；全部计算发生在四个原子 Skill 的专属工作台内。";

export interface LandingCardCopy {
  /** 展示标签。 */
  label: string;
  /** 简明职责（不含公式）。 */
  responsibilities: string;
  /** 来源/已知局限（简短、无私有数据）。 */
  sourceStatus: string;
}

export const LANDING_CARD_COPY: Record<string, LandingCardCopy> = {
  [VALUATION_MODEL_CORE_SKILL_ID]: {
    label: "估值核心",
    responsibilities: "通用 FCFF 估值核心：经营、再投资与终值的确定性服务端计算与审计。",
    sourceStatus: "自通用七表模板抽象；来源资产负债表缺失时按失败处理，不静默补数。",
  },
  [CXMT_DOUBLE_BAND_SKILL_ID]: {
    label: "长鑫 · 双带",
    responsibilities: "长鑫双带估值：周期带与范式带两条独立 DCF 路径的复现与交叉检查。",
    sourceStatus: "复现 CXMT V7.4 来源锚点；WACC 合理性与来源报表检查强制留痕。",
  },
  [BLTH_DCF_SKILL_ID]: {
    label: "百利天恒 DCF",
    responsibilities: "百利天恒组合 DCF：校准锚定基线与可重放发布审计。",
    sourceStatus: "锚定 BLTH Excel 基线 v6.38；终值集中度超限时显式告警。",
  },
  [BUFFETT_SYSTEM_FLOW_SKILL_ID]: {
    label: "Buffett Flow",
    responsibilities: "Buffett 投资工作流：研究→门禁→子运行→断路器→报告的编排与留痕。",
    sourceStatus: "证据正文与私有输入不进入统一视图；仅展示阶段与报告状态摘要。",
  },
};

/** 预警中心（无公式、无私有数据；按原子 Skill 归组）。 */
export interface LandingWarning {
  key: string;
  skillIds: string[];
  title: string;
  description: string;
}

export const LANDING_WARNINGS: readonly LandingWarning[] = [
  {
    key: "generic-source-bs",
    skillIds: [VALUATION_MODEL_CORE_SKILL_ID],
    title: "通用来源资产负债表失败",
    description: "通用七表来源的资产负债表缺失或校验失败时，运行以失败告终并在预警中心可见，绝不用估计值顶替。",
  },
  {
    key: "cxmt-source-bs",
    skillIds: [CXMT_DOUBLE_BAND_SKILL_ID],
    title: "CXMT 来源报表失败",
    description: "CXMT 来源报表（含资产负债表）校验失败时显式失败；来源状态在卡片与运行历史中可见。",
  },
  {
    key: "cxmt-wacc-reasonability",
    skillIds: [CXMT_DOUBLE_BAND_SKILL_ID],
    title: "CXMT WACC 合理性",
    description: "WACC 超出来源锚定的合理区间时触发合理性告警，须复核后重跑。",
  },
  {
    key: "blth-terminal-concentration",
    skillIds: [BLTH_DCF_SKILL_ID],
    title: "BLTH 终值集中度",
    description: "终值占估值比重过高时显式告警，提示终值假设主导结论。",
  },
  {
    key: "provenance-incomplete",
    skillIds: [VALUATION_MODEL_CORE_SKILL_ID, CXMT_DOUBLE_BAND_SKILL_ID, BLTH_DCF_SKILL_ID, BUFFETT_SYSTEM_FLOW_SKILL_ID],
    title: "来源链不完整",
    description: "运行证据的来源链（provenance）不完整时，统一视图只给出告警状态，不展示推导结果摘要。",
  },
  {
    key: "replay-unavailable",
    skillIds: [VALUATION_MODEL_CORE_SKILL_ID, CXMT_DOUBLE_BAND_SKILL_ID, BLTH_DCF_SKILL_ID],
    title: "重放不可用",
    description: "历史运行不可逐位重放（制品缺失/漂移）时标记为不可重放，绝不静默降级为“已验证”。",
  },
];

// ─── 旧 profile 迁移（服务端重定向；Nike 示例除外） ──────────────────────────

export const LEGACY_PROFILE_REDIRECTS: Record<string, string> = {
  "generic-dcf": "/models/valuation-model-core",
  generic: "/models/valuation-model-core",
  "valuation-model-core": "/models/valuation-model-core",
  cxmt: "/models/cxmt-double-band",
  "cxmt-double-band": "/models/cxmt-double-band",
  blth: "/models/blth-dcf",
  "blth-dcf": "/models/blth-dcf",
  buffett: "/playground/buffett-system-flow",
  "buffett-system-flow": "/playground/buffett-system-flow",
};

/** 保留为显式标注的有限示例 / 回归视图；永不成为原子卡片，也不自动计算。 */
export const NIKE_EXAMPLE_PROFILE = "nike-china-sotp";

export const NIKE_EXAMPLE_DISCLOSURE =
  "Nike China · SOTP 是显式标注的有限示例 / 回归视图：仅复算文档披露的分部估值桥，用作文档口径回归，不提供输入编辑或自动计算；它不是原子 Skill 卡片，也不进入统一计算流程。";

// ─── 卡片视图模型（注册表驱动；恰好四张） ────────────────────────────────────

export interface LandingCard {
  skillId: string;
  route: string;
  runtimeKind: "model" | "workflow";
  skillVersion: string;
  engineVersion: string;
  releaseDigest: string;
  responsibilities: string;
  sourceStatus: string;
  available: boolean;
}

/**
 * 由 PLAYGROUNDS 生成卡片视图模型。availability 由调用方按 skillId 提供
 * （服务端 grant 引擎计算）；任一 skillId 缺文案或多出注册表条目均 fail-fast。
 */
export function buildLandingCards(
  availability: Record<string, boolean>,
): LandingCard[] {
  return listPlaygrounds().map((def: PlaygroundDefinition) => {
    const copy = LANDING_CARD_COPY[def.skillId];
    if (!copy) throw new Error(`landing copy missing for playground ${def.skillId}`);
    const available = availability[def.skillId];
    if (typeof available !== "boolean") {
      throw new Error(`landing availability missing for playground ${def.skillId}`);
    }
    return {
      skillId: def.skillId,
      route: def.route,
      runtimeKind: def.kind,
      skillVersion: LANDING_SKILL_VERSIONS[def.skillId],
      engineVersion: def.version.engineVersion,
      releaseDigest: def.version.releaseDigest,
      responsibilities: copy.responsibilities,
      sourceStatus: copy.sourceStatus,
      available,
    };
  });
}

/** 统一 landing 必须恰好渲染四张注册表卡片（回归护栏）。 */
export function assertLandingCardCount(cards: LandingCard[]): void {
  if (cards.length !== 4) {
    throw new Error(`unified valuation landing must render exactly 4 registry cards, got ${cards.length}`);
  }
}
