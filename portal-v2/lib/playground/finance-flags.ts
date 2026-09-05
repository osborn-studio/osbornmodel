export function tradingCompsEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.FINANCE_TRADING_COMPS_ENABLED === "true" && env.RUN_PERSISTENCE_ENABLED === "true" && env.RUN_HISTORY_ENABLED === "true" && env.RUN_REPLAY_ENABLED === "true" && env.FINANCE_TRIAL_EVENTS_ENABLED === "true";
}

export function financeRuntimeState(skillId: string, env: Readonly<Record<string, string | undefined>> = process.env) {
  return (financialFactsEnabled(skillId, env) || (skillId === "finance.three-statement-forecast" && threeStatementEnabled(env)) || (skillId === "equity.trading-comps" && tradingCompsEnabled(env)) || (skillId === "research.company-onepager" && companyOnepagerEnabled(env))) ? { state: "available", modes: ["sample", "upload"], live: false } as const : { state: "planned", modes: [], live: false } as const;
}

export function companyOnepagerEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.FINANCE_COMPANY_ONEPAGER_ENABLED === "true" && env.RUN_PERSISTENCE_ENABLED === "true" && env.RUN_HISTORY_ENABLED === "true" && env.RUN_REPLAY_ENABLED === "true" && env.FINANCE_TRIAL_EVENTS_ENABLED === "true";
}

export function threeStatementEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.FINANCE_THREE_STATEMENT_ENABLED === "true" && env.RUN_PERSISTENCE_ENABLED === "true" && env.RUN_HISTORY_ENABLED === "true" && env.RUN_REPLAY_ENABLED === "true" && env.FINANCE_TRIAL_EVENTS_ENABLED === "true";
}

export function financialFactsEnabled(skillId: string, env: Readonly<Record<string, string | undefined>> = process.env) {
  const flag = ({ 'finance.data-search': 'FINANCE_DATA_SEARCH_ENABLED', 'finance.earnings-interpretation': 'FINANCE_EARNINGS_INTERPRETATION_ENABLED', 'finance.operating-analysis': 'FINANCE_OPERATING_ANALYSIS_ENABLED' } as Record<string, string>)[skillId];
  return !!flag && env[flag] === 'true' && env.RUN_PERSISTENCE_ENABLED === 'true' && env.RUN_HISTORY_ENABLED === 'true' && env.RUN_REPLAY_ENABLED === 'true' && env.FINANCE_TRIAL_EVENTS_ENABLED === 'true';
}
