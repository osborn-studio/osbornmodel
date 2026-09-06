/** F0 navigation whitelist. Planned capabilities are not executable Hub releases. */
export const FINANCE_WORKBENCHES = [
  { id: "statements", title: "财报与预测", route: "/finance#statements", kind: "workbench" },
  { id: "valuation", title: "估值与交易", route: "/valuation-workbench#finance-valuation", kind: "workbench" },
  { id: "portfolio", title: "持仓与复盘", route: "/finance#portfolio", kind: "workbench" },
  { id: "company", title: "公司研究", route: "/finance#company", kind: "workbench" },
  { id: "data", title: "共用金融数据", route: "/finance#data", kind: "tool" },
] as const;
export type FinanceWorkbenchId = typeof FINANCE_WORKBENCHES[number]["id"];
export const FINANCE_CAPABILITIES = [
  { skillId: "finance.earnings-interpretation", workbench: "statements", title: "财报解读", phase: "F4" },
  { skillId: "finance.operating-analysis", workbench: "statements", title: "经营分析", phase: "F4" },
  { skillId: "finance.three-statement-forecast", workbench: "statements", title: "三表预测", phase: "F3" },
  { skillId: "equity.trading-comps", workbench: "valuation", title: "可比公司估值", phase: "F1" },
  { skillId: "equity.transaction-comps", workbench: "valuation", title: "可比交易", phase: "F5" },
  { skillId: "finance.portfolio-diagnosis", workbench: "portfolio", title: "持仓诊断", phase: "F5" },
  { skillId: "finance.investment-review", workbench: "portfolio", title: "投资复盘", phase: "F5" },
  { skillId: "research.company-onepager", workbench: "company", title: "公司一页纸", phase: "F2" },
  { skillId: "research.company-update", workbench: "company", title: "公司跟踪更新", phase: "F6" },
  { skillId: "finance.data-search", workbench: "data", title: "金融数据搜索", phase: "F4" },
] as const satisfies readonly { skillId: string; workbench: FinanceWorkbenchId; title: string; phase: string }[];
export type FinanceCapabilityId = typeof FINANCE_CAPABILITIES[number]["skillId"];
export function financeCapabilityRoute(skillId: string): string | undefined {
  const routes: Partial<Record<FinanceCapabilityId, string>> = {
    'equity.trading-comps': '/valuation-workbench#trading-comps',
    'research.company-onepager': '/finance#company-onepager',
    'research.company-update': '/finance#company-update',
    'finance.three-statement-forecast': '/finance#three-statement',
    'finance.data-search': '/finance#financial-facts',
    'finance.earnings-interpretation': '/finance#financial-facts',
    'finance.operating-analysis': '/finance#financial-facts',
    'equity.transaction-comps': '/finance#portfolio-review',
    'finance.portfolio-diagnosis': '/finance#portfolio-review',
    'finance.investment-review': '/finance#portfolio-review',
  };
  return Object.hasOwn(routes, skillId) ? routes[skillId as FinanceCapabilityId] : undefined;
}
