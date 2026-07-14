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
      // 代码级默认（owner 决策 2026-07-14：OsbornModel 范围内必须具备搜索、尽量走 Brave）：
      // 显式 SEARCH_PROVIDER 优先；否则有 BRAVE key ⇒ router（Brave-first 链），
      // 退而有 legacy SEARCH_API_KEY ⇒ tavily，最后才是 none。搜索能力不再依赖 env 记得配。
      provider: env.SEARCH_PROVIDER ?? (env.BRAVE_SEARCH_API_KEY ? "router" : env.SEARCH_API_KEY ? "tavily" : "none"),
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
