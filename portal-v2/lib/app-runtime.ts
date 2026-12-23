import { HUB_ROUTE } from "./hub-routes";

export type AppRuntimeKind = "cloud-compute" | "cloud-workflow" | "cloud-generation" | "cloud-research" | "browser-compute";
/** Deployment dependency inventory, not a claim that a live smoke has passed. */
export const APP_RUNTIME: Record<string, { kind: AppRuntimeKind; dataMode: string; requiredFlags: string[] }> = {
  "re.mixeduse-dev-underwriting": { kind: "cloud-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "re.income-hold-underwriting": { kind: "cloud-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "re.logistics-dev-underwriting": { kind: "cloud-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "re.datacenter-idc-underwriting": { kind: "cloud-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "equity.blth-dcf": { kind: "cloud-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "equity.valuation-model-core": { kind: "cloud-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "equity.cxmt-double-band": { kind: "cloud-compute", dataMode: "company-specific-sample-or-user-input", requiredFlags: [] },
  "equity.auditable-valuation-workbench": { kind: "cloud-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "investment.buffett-system-flow": { kind: "cloud-workflow", dataMode: "user-input", requiredFlags: ["BUFFETT_WORKFLOW_ENABLED", "RUN_PERSISTENCE_ENABLED", "RUN_HISTORY_ENABLED"] },
  "equity.generic-dcf": { kind: "cloud-generation", dataMode: "public-sources-and-user-assumptions", requiredFlags: [] },
  "deck.project-pitch": { kind: "cloud-generation", dataMode: "user-input", requiredFlags: [] },
  "ecommerce.review-analyzer": { kind: "cloud-generation", dataMode: "sample-or-user-input", requiredFlags: [] },
  "research.company-diligence": { kind: "cloud-research", dataMode: "public-sources", requiredFlags: [] },
  "research.ic-memo": { kind: "cloud-research", dataMode: "public-sources-and-user-input", requiredFlags: [] },
  "research.industry-chain-diligence": { kind: "cloud-research", dataMode: "public-sources", requiredFlags: [] },
  "research.investor-lp-tracking": { kind: "cloud-research", dataMode: "public-sources", requiredFlags: [] },
  "research.ma-scan": { kind: "cloud-research", dataMode: "public-sources", requiredFlags: [] },
  "research.pe-portfolio": { kind: "cloud-research", dataMode: "public-sources", requiredFlags: [] },
  "re.dc-platform-model": { kind: "browser-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "osborn-pa.osborn-pa-team": { kind: "browser-compute", dataMode: "fictional-demo", requiredFlags: [] },
  "dashboard.market-tracking": { kind: "browser-compute", dataMode: "manual-browser-storage", requiredFlags: [] },
  "dashboard.asset-operations": { kind: "browser-compute", dataMode: "manual-browser-storage", requiredFlags: [] },
  "signals.group-effect-ledger": { kind: "browser-compute", dataMode: "sample-or-user-input", requiredFlags: [] },
  "content.article-quality-analyzer": { kind: "browser-compute", dataMode: "ephemeral-user-text", requiredFlags: [] },
};

export function appRuntimeInventory() {
  return Object.entries(APP_RUNTIME).map(([skillId, runtime]) => ({ skillId, route: HUB_ROUTE[skillId], ...runtime }));
}

/** Finance capabilities extend existing workbenches without adding standalone apps. */
export { FINANCE_WORKBENCHES, FINANCE_CAPABILITIES } from "./playground/finance-registry";

export { financeRuntimeState } from "./playground/finance-flags";
