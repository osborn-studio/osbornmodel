export interface ProviderConfig {
  provider: string;
  apiKey: string;
  baseUrl?: string;
  model: string;
}

export interface SearchConfig {
  provider: string;
  apiKey: string;          // legacy (tavily)
  braveSearchKey: string;
  braveAnswerKey: string;
  anysearchKey: string;
}

export interface Config {
  port: number;
  backendApiKey: string;
  dbPath: string;
  jobTimeoutMs: number;
  jobConcurrency: number;
  primary: ProviderConfig;
  verifier: ProviderConfig;
  search: SearchConfig;
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env): Config {
  const backendApiKey = env.BACKEND_API_KEY;
  if (!backendApiKey) throw new Error("缺少环境变量 BACKEND_API_KEY");

  const provider = (prefix: string, defModel: string): ProviderConfig => ({
    provider: env[`${prefix}_PROVIDER`] ?? "mock",
    apiKey: env[`${prefix}_API_KEY`] ?? "",
    baseUrl: env[`${prefix}_BASE_URL`] || undefined,
    model: env[`${prefix}_MODEL`] ?? defModel,
  });

  const cfg: Config = {
    port: Number(env.PORT ?? 8990),
    backendApiKey,
    dbPath: env.DB_PATH ?? "./data/research.db",
    jobTimeoutMs: Number(env.JOB_TIMEOUT_MS ?? 30 * 60_000),
    jobConcurrency: Math.max(1, Number(env.JOB_CONCURRENCY ?? 3)),
    primary: provider("PRIMARY", "claude-sonnet-4-6"),
    verifier: provider("VERIFIER", "deepseek-chat"),
    search: {
      provider: env.SEARCH_PROVIDER ?? "none",
      apiKey: env.SEARCH_API_KEY ?? "",
      braveSearchKey: env.BRAVE_SEARCH_API_KEY ?? "",
      braveAnswerKey: env.BRAVE_ANSWER_API_KEY ?? "",
      anysearchKey: env.ANYSEARCH_API_KEY ?? "",
    },
  };

  for (const [name, p] of [["PRIMARY", cfg.primary], ["VERIFIER", cfg.verifier]] as const) {
    if (p.provider !== "mock" && !p.apiKey) throw new Error(`${name}_PROVIDER=${p.provider} 需要 ${name}_API_KEY`);
  }
  if (!["none", "mock", "router"].includes(cfg.search.provider) && !cfg.search.apiKey) {
    throw new Error(`SEARCH_PROVIDER=${cfg.search.provider} 需要 SEARCH_API_KEY`);
  }
  if (cfg.search.provider === "router" && !cfg.search.braveSearchKey) {
    throw new Error("SEARCH_PROVIDER=router 需要 BRAVE_SEARCH_API_KEY（answer/anysearch key 可选）");
  }
  return cfg;
}
