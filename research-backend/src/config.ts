import { DEFAULT_DATA_ROOT, resolveProductionDbPath } from "./db-path-guard";
import { assertProductionProviders } from "./provider-guard";

export interface ProviderConfig {
  provider: string;
  apiKey: string;
  baseUrl?: string;
  model: string;
}

export interface FinanceResearchConfig {
  pair: 'qwen38-deepseek4' | 'deepseek4-qwen38';
  /** Runtime-only credentials reused from explicitly matched official provider configuration. */
  qwenApiKey: string;
  deepseekApiKey: string;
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
  storageBackend: "sqlite" | "postgres";
  /** Runtime-only URL; production points at Supavisor transaction mode (6543). */
  databaseUrl?: string;
  databaseCaPath?: string;
  databasePoolMax: number;
  /** RM-2：生产模式（NODE_ENV=production，容器内由 Dockerfile 固定）。 */
  production: boolean;
  /** RM-2：挂载数据根（DATA_ROOT，默认 /var/lib/osbornmodel）。 */
  dataRoot: string;
  jobTimeoutMs: number;
  jobConcurrency: number;
  /** RM-3A：单次租约时长。进程被 kill -9 后，任务最多在这么久之后被重新投递。 */
  jobLeaseMs: number;
  /** RM-3A：投递次数上限，超过即进死信。 */
  jobMaxAttempts: number;
  /** RM-3A：重试退避基数与上限（第 n 次失败等待 min(base * 2^(n-1), max)）。 */
  jobBackoffBaseMs: number;
  jobBackoffMaxMs: number;
  /** RM-3A：SIGTERM 排空时留给在途任务收尾的宽限，必须小于停机强杀时限。 */
  jobDrainGraceMs: number;
  /** RM-3A：租约到期时间的绝对上限，给时钟异常兜底（超出即视为损坏值）。 */
  jobMaxLeaseMs: number;
  /** RM-3A：单次启动最多收编多少条孤儿任务。超出的原样留到下次，绝不判失败。 */
  jobReconcileMaxAdopt: number;
  primary: ProviderConfig;
  verifier: ProviderConfig;
  /** Absent means disabled. Never falls back to the legacy provider pair. */
  financeResearch?: FinanceResearchConfig;
  search: SearchConfig;
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env = process.env): Config {
  const backendApiKey = env.BACKEND_API_KEY;
  if (!backendApiKey) throw new Error("缺少环境变量 BACKEND_API_KEY");

  // RM-2 Task 4：数据库路径统一经 DATABASE_PATH（canonical）供给；
  // DB_PATH 仅作 Mac launchd 时代的 legacy 兜底。生产模式（NODE_ENV=production）
  // 强制路径落在挂载数据根之内，拒绝 :memory: —— 见 db-path-guard.ts（ADR-RM-003 单写者约束）。
  const production = env.NODE_ENV === "production";
  const dataRoot = env.DATA_ROOT ?? DEFAULT_DATA_ROOT;
  const storageBackend = env.RESEARCH_STORAGE_BACKEND ?? "sqlite";
  if (storageBackend !== "sqlite" && storageBackend !== "postgres") {
    throw new Error("RESEARCH_STORAGE_BACKEND 必须是 sqlite 或 postgres");
  }
  const rawDbPath = env.DATABASE_PATH ?? env.DB_PATH ?? "./data/research.db";
  const dbPath = production && storageBackend === "sqlite" ? resolveProductionDbPath(rawDbPath, dataRoot) : rawDbPath;
  const databaseUrl = env.RESEARCH_DATABASE_URL || undefined;
  const databaseCaPath = env.RESEARCH_DATABASE_CA_PATH || undefined;
  if (storageBackend === "postgres" && !databaseUrl) {
    throw new Error("RESEARCH_STORAGE_BACKEND=postgres 需要 RESEARCH_DATABASE_URL");
  }
  if (production && storageBackend === "postgres" && !databaseCaPath) {
    throw new Error("生产 RESEARCH_STORAGE_BACKEND=postgres 需要 RESEARCH_DATABASE_CA_PATH");
  }

  const provider = (prefix: string, defModel: string): ProviderConfig => ({
    provider: env[`${prefix}_PROVIDER`] ?? "mock",
    apiKey: env[`${prefix}_API_KEY`] ?? "",
    baseUrl: env[`${prefix}_BASE_URL`] || undefined,
    model: env[`${prefix}_MODEL`] ?? defModel,
  });

  const cfg: Config = {
    port: Number(env.PORT ?? 8990),
    backendApiKey,
    dbPath,
    storageBackend,
    databaseUrl,
    databaseCaPath,
    databasePoolMax: Math.max(1, Math.min(20, Number(env.RESEARCH_DATABASE_POOL_MAX ?? 6))),
    production,
    dataRoot,
    jobTimeoutMs: Number(env.JOB_TIMEOUT_MS ?? 30 * 60_000),
    jobConcurrency: Math.max(1, Number(env.JOB_CONCURRENCY ?? 3)),
    // RM-3A 队列参数。默认值的取舍：租约 60s + 心跳 15s（池内按 leaseMs/4）意味着
    // kill -9 之后最坏 60s 恢复；退避 5s 起、封顶 5min，配合 3 次投递上限，
    // 一个必然失败的任务最多占用 ~5min 就进死信，不会无限重投烧 provider 额度。
    jobLeaseMs: Math.max(1_000, Number(env.JOB_LEASE_MS ?? 60_000)),
    jobMaxAttempts: Math.max(1, Number(env.JOB_MAX_ATTEMPTS ?? 3)),
    jobBackoffBaseMs: Math.max(0, Number(env.JOB_BACKOFF_BASE_MS ?? 5_000)),
    jobBackoffMaxMs: Math.max(0, Number(env.JOB_BACKOFF_MAX_MS ?? 5 * 60_000)),
    jobDrainGraceMs: Math.max(0, Number(env.JOB_DRAIN_GRACE_MS ?? 5_000)),
    // 上限必须始终 >= 单次租约。两个值单独看都"合法"，配在一起却会让每一条
    // 授出的租约当场落在上限之外、立刻被判为损坏 —— 整个队列停摆
    // （codex review round 4 的 P1）。这里把上限抬上去，而不是把租约压下来：
    // 运维显式要求的租约时长应当被尊重。
    jobMaxLeaseMs: Math.max(
      1_000,
      Number(env.JOB_MAX_LEASE_MS ?? 15 * 60_000),
      Math.max(1_000, Number(env.JOB_LEASE_MS ?? 60_000)),
    ),
    jobReconcileMaxAdopt: Math.max(1, Number(env.JOB_RECONCILE_MAX_ADOPT ?? 1_000)),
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

  if (env.FINANCE_RESEARCH_MODEL_PAIR !== undefined) {
    const pair = env.FINANCE_RESEARCH_MODEL_PAIR;
    const deepseekBase = cfg.primary.baseUrl?.replace(/\/$/, '');
    const qwenBase = cfg.verifier.baseUrl?.replace(/\/$/, '');
    if ((pair !== 'qwen38-deepseek4' && pair !== 'deepseek4-qwen38') ||
      cfg.primary.provider !== 'openai-compat' || cfg.verifier.provider !== 'openai-compat' ||
      !deepseekBase || !['https://api.deepseek.com', 'https://api.deepseek.com/v1'].includes(deepseekBase) ||
      qwenBase !== 'https://dashscope.aliyuncs.com/compatible-mode/v1' ||
      !cfg.primary.apiKey.trim() || !cfg.verifier.apiKey.trim()) {
      throw new Error('FINANCE_RESEARCH_CONFIGURATION_INVALID');
    }
    cfg.financeResearch = { pair, qwenApiKey: cfg.verifier.apiKey, deepseekApiKey: cfg.primary.apiKey };
  }

  for (const [name, p] of [["PRIMARY", cfg.primary], ["VERIFIER", cfg.verifier]] as const) {
    if (p.provider !== "mock" && !p.apiKey) throw new Error(`${name}_PROVIDER=${p.provider} 需要 ${name}_API_KEY`);
  }
  if (!["none", "mock", "router"].includes(cfg.search.provider) && !cfg.search.apiKey) {
    throw new Error(`SEARCH_PROVIDER=${cfg.search.provider} 需要 SEARCH_API_KEY`);
  }
  if (cfg.search.provider === "router" && !cfg.search.braveSearchKey) {
    throw new Error("SEARCH_PROVIDER=router 需要 BRAVE_SEARCH_API_KEY（answer/anysearch key 可选）");
  }

  // RM-2 Gate B2（ledger `rm2-BLOCKER-mock-provider-not-fail-closed`）：以上断言只覆盖
  // 「配置自相矛盾」，对「配置被省略」永不触发 —— 忘配 PRIMARY_API_KEY 的生产实例会带着
  // mock provider 完全变绿并对外提供假研究。生产模式下把 mock/缺省/无搜索升级为硬性拒绝。
  // 生产信号复用 db-path-guard 的同一个 `production`（NODE_ENV=production），不新造第二套。
  // 传入的是【解析后】的 search provider，故"未设置且无任何搜索 key ⇒ none"同样被拒。
  if (production) {
    // Production endpoints are managed services, never configurable desktop bridges.
    for (const p of [cfg.primary, cfg.verifier]) {
      const allowed = p.provider === 'anthropic' ? ['https://api.anthropic.com'] : ['https://api.openai.com/v1', 'https://api.deepseek.com', 'https://api.deepseek.com/v1', 'https://dashscope.aliyuncs.com/compatible-mode/v1'];
      if (p.baseUrl && !allowed.includes(p.baseUrl.replace(/\/$/, ''))) throw new Error('Production provider must use an approved cloud endpoint');
    }
    if (cfg.storageBackend === 'postgres') {
      const db = new URL(cfg.databaseUrl!);
      if (!['postgres:', 'postgresql:'].includes(db.protocol) || !(/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(db.hostname) || /^db\.[a-z0-9-]+\.supabase\.co$/.test(db.hostname)) || !['5432', '6543'].includes(db.port) || db.search || db.hash) throw new Error('Production database must use a managed cloud endpoint');
    }
    assertProductionProviders({
      PRIMARY_PROVIDER: env.PRIMARY_PROVIDER,
      VERIFIER_PROVIDER: env.VERIFIER_PROVIDER,
      SEARCH_PROVIDER: cfg.search.provider,
    });
  }
  return cfg;
}
