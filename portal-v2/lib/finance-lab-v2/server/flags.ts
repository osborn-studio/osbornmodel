export function calculationsEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env.FINANCE_LAB_V2_CALCULATIONS_ENABLED === "true" && env.VERCEL === "1"
    && env.RUN_PERSISTENCE_ENABLED === "true" && env.RUN_HISTORY_ENABLED === "true"
    && env.RUN_REPLAY_ENABLED === "true" && env.FINANCE_TRIAL_EVENTS_ENABLED === "true";
}
