// Maps an OSBORN Studio Skill Hub skill id to its live tool route inside this portal.
export const HUB_ROUTE: Record<string, string> = {
  "equity.auditable-valuation-workbench": "/valuation-workbench",
  // WP-30/31/33：补齐四个原子估值 Skill 的 Hub 深链映射（与 playground registry
  // 的 route 单一来源一致）。
  "investment.buffett-system-flow": "/playground/buffett-system-flow",
  "equity.cxmt-double-band": "/models/cxmt-double-band",
  "re.mixeduse-dev-underwriting": "/models/msm",
  "re.income-hold-underwriting": "/models/income-hold",
  "re.logistics-dev-underwriting": "/models/logistics-dev-core",
  "re.datacenter-idc-underwriting": "/models/dc-idc",
  "equity.blth-dcf": "/models/blth-dcf",
  "equity.valuation-model-core": "/models/valuation-model-core",
  "equity.generic-dcf": "/dcf",
  "research.company-diligence": "/diligence",
  "research.ic-memo": "/research/ic-memo",
  "research.industry-chain-diligence": "/research/industry-chain",
  "research.investor-lp-tracking": "/research/investor-tracking",
  "research.ma-scan": "/research/ma-scan",
  "research.pe-portfolio": "/research/pe-portfolio",
  "deck.project-pitch": "/pitch",
  "osborn-pa.osborn-pa-team": "/playground/osborn-pa-team",
  "dashboard.market-tracking": "/dashboard/market",
  "dashboard.asset-operations": "/dashboard/operations",
  "signals.group-effect-ledger": "/signals/group-effect",
  "ecommerce.review-analyzer": "/review-analyzer",
  "content.article-quality-analyzer": "/article-quality",
  "re.dc-platform-model": "/dc-platform",
};

export const DOMAIN_LABEL: Record<string, string> = {
  re: "房地产 / 基建承销",
  equity: "股权估值",
  research: "联网研究 / 尽调",
  deck: "演示生成",
  dashboard: "看板 / 资管",
  signals: "股票信号 / 台账",
  ecommerce: "电商 / 客户之声",
  content: "内容质量 / 写作",
  investment: "投资工作流",
  "osborn-pa": "团队协作",
};

// Restrained accents that sit inside the portal's navy/gold system.
export const DOMAIN_ACCENT: Record<string, string> = {
  re: "#2e75b6",
  equity: "#1f7a4d",
  research: "#9a7117",
  deck: "#9a4f7a",
  dashboard: "#1f6e7a",
  signals: "#b03a5b",
  ecommerce: "#8b5e34",
  content: "#5d5380",
  investment: "#1f7a4d",
  "osborn-pa": "#1f6e7a",
};
