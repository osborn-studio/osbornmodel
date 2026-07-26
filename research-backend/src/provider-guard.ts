// RM-2 Gate B2：生产模式 provider 守卫（fail-closed），与 db-path-guard.ts 同构、同信号。
//
// 背景（ledger `rm2-BLOCKER-mock-provider-not-fail-closed`，生产镜像实测）：
// config.ts 把 `PRIMARY_PROVIDER`/`VERIFIER_PROVIDER` 默认成 "mock"，而既有断言只在
// 「配置自相矛盾」（点名 provider 却缺 key）时触发，对「配置被省略」永不触发。
// 一台只是忘了配 PRIMARY_API_KEY 的生产实例因此完全变绿 —— 容器 healthy、
// GET /ready 200 {"ready":true}、外部探活满意 —— 却在把 MOCK 假研究当作真实金融分析对外提供。
// 同类问题还有搜索：无任何搜索 key 时 SEARCH_PROVIDER 解析为 "none"，
// 生产实例会在【零外部事实】的情况下继续产出"研究"。
//
// 处置：生产模式（NODE_ENV=production —— 与 db-path-guard.ts 完全同一个信号，
// 容器内由 Dockerfile 固定）下，mock/缺省/无搜索一律是硬性启动拒绝：
// 抛错 → initOrExit("config") 收敛为一行 `[startup] FATAL config …` + exit 78（EX_CONFIG）。
// 非生产（vitest / 本地开发）行为一字不改：mock 仍是便利默认。

/** 生产模式下禁止的 LLM provider（非生产替身）。 */
export const REFUSED_LLM_PROVIDERS = ["mock"] as const;
/** 生产模式下禁止的搜索 provider：mock=假结果；none=零外部事实。 */
export const REFUSED_SEARCH_PROVIDERS = ["mock", "none"] as const;

/** 大小写/空白归一 —— " MoCk " 不得绕过守卫。 */
function normalize(raw: string | undefined): string {
  return (raw ?? "").trim().toLowerCase();
}

export interface ProviderEnv {
  PRIMARY_PROVIDER?: string;
  VERIFIER_PROVIDER?: string;
  /** 已解析的搜索 provider（config.ts 的代码级默认解析结果），或原始 env 值。 */
  SEARCH_PROVIDER?: string;
}

function assertLlm(varName: string, raw: string | undefined): void {
  const v = normalize(raw);
  if (v === "") {
    throw new Error(
      `生产模式必须显式设置 ${varName}：未设置时代码默认 mock —— ` +
        `会让实例在完全变绿（/ready 200）的同时把假研究当作真实金融分析对外提供。拒绝启动（fail-closed）`,
    );
  }
  if ((REFUSED_LLM_PROVIDERS as readonly string[]).includes(v)) {
    throw new Error(
      `生产模式拒绝 ${varName}=${raw}：mock provider 只产出假研究，绝不可对外服务。拒绝启动（fail-closed）`,
    );
  }
}

/**
 * 生产模式 provider 全量校验。任一违规 → 抛错，错误信息点名【出问题的那个变量】。
 * @param env 只取 provider 相关三个键；SEARCH_PROVIDER 传入的应是 config.ts 解析后的值
 *            （未设置且无任何搜索 key 时解析为 "none"，同样必须被拒）。
 */
export function assertProductionProviders(env: ProviderEnv): void {
  assertLlm("PRIMARY_PROVIDER", env.PRIMARY_PROVIDER);
  assertLlm("VERIFIER_PROVIDER", env.VERIFIER_PROVIDER);

  const search = normalize(env.SEARCH_PROVIDER);
  if (search === "" || (REFUSED_SEARCH_PROVIDERS as readonly string[]).includes(search)) {
    throw new Error(
      `生产模式拒绝 SEARCH_PROVIDER=${search || "(未设置⇒none)"}：` +
        `mock 是假结果、none 是零外部事实，两者都会让"研究"退化为无依据生成。` +
        `请配置 BRAVE_SEARCH_API_KEY（⇒router）或显式的搜索 provider + key。拒绝启动（fail-closed）`,
    );
  }
}
