import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const base = { BACKEND_API_KEY: "k", PRIMARY_PROVIDER: "mock", VERIFIER_PROVIDER: "mock", SEARCH_PROVIDER: "mock" };

describe("loadConfig", () => {
  it("缺 BACKEND_API_KEY 时抛错", () => {
    expect(() => loadConfig({})).toThrow(/BACKEND_API_KEY/);
  });
  it("默认值正确", () => {
    const c = loadConfig({ ...base });
    expect(c.port).toBe(8990);
    expect(c.jobTimeoutMs).toBe(1800000);
    expect(c.dbPath).toBe("./data/research.db");
    expect(c.primary.provider).toBe("mock");
  });
  it("非 mock provider 缺 key 时抛错", () => {
    expect(() => loadConfig({ ...base, PRIMARY_PROVIDER: "anthropic" })).toThrow(/PRIMARY_API_KEY/);
    expect(() => loadConfig({ ...base, SEARCH_PROVIDER: "tavily" })).toThrow(/SEARCH_API_KEY/);
  });
  it("读取自定义值", () => {
    const c = loadConfig({ ...base, PORT: "9001", PRIMARY_PROVIDER: "openai-compat", PRIMARY_API_KEY: "x", PRIMARY_BASE_URL: "https://api.deepseek.com", PRIMARY_MODEL: "deepseek-chat" });
    expect(c.port).toBe(9001);
    expect(c.primary).toEqual({ provider: "openai-compat", apiKey: "x", baseUrl: "https://api.deepseek.com", model: "deepseek-chat" });
  });
  it("PostgreSQL 需要连接串，生产还必须提供 CA", () => {
    expect(() => loadConfig({ ...base, RESEARCH_STORAGE_BACKEND: "postgres" })).toThrow(/RESEARCH_DATABASE_URL/);
    expect(() => loadConfig({
      BACKEND_API_KEY: "k", NODE_ENV: "production",
      RESEARCH_STORAGE_BACKEND: "postgres", RESEARCH_DATABASE_URL: "postgresql://runtime@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
      PRIMARY_PROVIDER: "openai-compat", PRIMARY_API_KEY: "p",
      VERIFIER_PROVIDER: "openai-compat", VERIFIER_API_KEY: "v",
      SEARCH_PROVIDER: "tavily", SEARCH_API_KEY: "s",
    })).toThrow(/RESEARCH_DATABASE_CA_PATH/);
    const configured = loadConfig({
      BACKEND_API_KEY: "k", NODE_ENV: "production",
      RESEARCH_STORAGE_BACKEND: "postgres", RESEARCH_DATABASE_URL: "postgresql://runtime@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres",
      RESEARCH_DATABASE_CA_PATH: "/run/secrets/prod-ca-2021.crt", RESEARCH_DATABASE_POOL_MAX: "8",
      PRIMARY_PROVIDER: "openai-compat", PRIMARY_API_KEY: "p",
      VERIFIER_PROVIDER: "openai-compat", VERIFIER_API_KEY: "v",
      SEARCH_PROVIDER: "tavily", SEARCH_API_KEY: "s",
    });
    expect(configured).toMatchObject({ storageBackend: "postgres", databasePoolMax: 8 });
  });
  it("router provider 读取 Brave/AnySearch keys", () => {
    const c = loadConfig({
      ...base, SEARCH_PROVIDER: "router",
      BRAVE_SEARCH_API_KEY: "bs", BRAVE_ANSWER_API_KEY: "ba", ANYSEARCH_API_KEY: "as",
    });
    expect(c.search).toMatchObject({
      provider: "router", braveSearchKey: "bs", braveAnswerKey: "ba", anysearchKey: "as",
    });
  });
  it("router 需要 BRAVE_SEARCH_API_KEY", () => {
    expect(() => loadConfig({ ...base, SEARCH_PROVIDER: "router" })).toThrow(/BRAVE_SEARCH_API_KEY/);
  });
  it("router 的 answer/anysearch key 可缺省（降级链容忍）", () => {
    const c = loadConfig({ ...base, SEARCH_PROVIDER: "router", BRAVE_SEARCH_API_KEY: "bs" });
    expect(c.search.braveAnswerKey).toBe("");
    expect(c.search.anysearchKey).toBe("");
  });

  // 代码级 Brave-first 默认（owner 决策 2026-07-14）：SEARCH_PROVIDER 缺省时按 key 自动解析。
  describe("SEARCH_PROVIDER 缺省时的代码级默认", () => {
    const noSp = { BACKEND_API_KEY: "k", PRIMARY_PROVIDER: "mock", VERIFIER_PROVIDER: "mock" };
    it("有 BRAVE_SEARCH_API_KEY ⇒ 自动 router（Brave-first）", () => {
      const c = loadConfig({ ...noSp, BRAVE_SEARCH_API_KEY: "bs" });
      expect(c.search.provider).toBe("router");
      expect(c.search.braveSearchKey).toBe("bs");
    });
    it("无 BRAVE 但有 legacy SEARCH_API_KEY ⇒ tavily", () => {
      const c = loadConfig({ ...noSp, SEARCH_API_KEY: "tv" });
      expect(c.search.provider).toBe("tavily");
    });
    it("两者皆无 ⇒ none（与旧行为一致）", () => {
      expect(loadConfig({ ...noSp }).search.provider).toBe("none");
    });
    it("显式 SEARCH_PROVIDER 永远优先于自动解析", () => {
      const c = loadConfig({ ...noSp, SEARCH_PROVIDER: "mock", BRAVE_SEARCH_API_KEY: "bs" });
      expect(c.search.provider).toBe("mock");
    });
  });
});

// RM-3A（ADR-RM-005 方案 C）：持久化队列的可调参数。
// 默认值不是随手填的：租约 60s + 池内 leaseMs/4 心跳 ⇒ kill -9 后最坏 60s 恢复；
// 退避 5s 起、封顶 5min，配合 3 次投递上限 ⇒ 必然失败的任务最多折腾约 5 分钟进死信，
// 不会无限重投烧 provider 额度；排空宽限 5s 必须小于 shutdown 的 10s 强杀时限。
describe("loadConfig：RM-3A 队列参数", () => {
  it("默认值", () => {
    const c = loadConfig({ ...base });
    expect(c.jobLeaseMs).toBe(60_000);
    expect(c.jobMaxAttempts).toBe(3);
    expect(c.jobBackoffBaseMs).toBe(5_000);
    expect(c.jobBackoffMaxMs).toBe(300_000);
    expect(c.jobDrainGraceMs).toBe(5_000);
    expect(c.jobMaxLeaseMs).toBe(900_000);
    expect(c.jobReconcileMaxAdopt).toBe(1_000);
  });

  it("租约上限必须显著大于单次租约（否则每次心跳都会被上限夹住）", () => {
    const c = loadConfig({ ...base });
    expect(c.jobMaxLeaseMs).toBeGreaterThan(c.jobLeaseMs);
  });

  it("排空宽限默认必须小于停机强杀时限（10s），否则强杀会先于排空发生", () => {
    expect(loadConfig({ ...base }).jobDrainGraceMs).toBeLessThan(10_000);
  });

  it("可经环境变量覆盖", () => {
    const c = loadConfig({
      ...base,
      JOB_LEASE_MS: "20000", JOB_MAX_ATTEMPTS: "5",
      JOB_BACKOFF_BASE_MS: "250", JOB_BACKOFF_MAX_MS: "9000", JOB_DRAIN_GRACE_MS: "1500",
      JOB_MAX_LEASE_MS: "60000", JOB_RECONCILE_MAX_ADOPT: "25",
    });
    expect(c.jobMaxLeaseMs).toBe(60_000);
    expect(c.jobReconcileMaxAdopt).toBe(25);
    expect(c.jobLeaseMs).toBe(20_000);
    expect(c.jobMaxAttempts).toBe(5);
    expect(c.jobBackoffBaseMs).toBe(250);
    expect(c.jobBackoffMaxMs).toBe(9_000);
    expect(c.jobDrainGraceMs).toBe(1_500);
  });

  it("荒谬值被夹到安全下界（租约不得短于 1s、投递上限不得为 0）", () => {
    const c = loadConfig({ ...base, JOB_LEASE_MS: "5", JOB_MAX_ATTEMPTS: "0", JOB_BACKOFF_BASE_MS: "-1" });
    expect(c.jobLeaseMs).toBe(1_000);
    expect(c.jobMaxAttempts).toBe(1);
    expect(c.jobBackoffBaseMs).toBe(0);
  });
});

// codex review round 4 的 P1：这两个值单独看都"合法"，配在一起却会让队列全停。
describe("loadConfig：租约上限必须始终不小于单次租约（否则整个队列停摆）", () => {
  it("JOB_LEASE_MS 超过默认上限时，上限被抬到至少等于租约", () => {
    const c = loadConfig({ ...base, JOB_LEASE_MS: "1800000" });   // 30 分钟租约 > 默认 15 分钟上限
    expect(c.jobLeaseMs).toBe(1_800_000);
    expect(c.jobMaxLeaseMs).toBeGreaterThanOrEqual(c.jobLeaseMs);
  });

  it("显式把上限配得比租约还小，同样会被纠正", () => {
    const c = loadConfig({ ...base, JOB_LEASE_MS: "60000", JOB_MAX_LEASE_MS: "1000" });
    expect(c.jobMaxLeaseMs).toBeGreaterThanOrEqual(c.jobLeaseMs);
  });

  it("上限本来就大于租约时保持原值", () => {
    const c = loadConfig({ ...base, JOB_LEASE_MS: "60000", JOB_MAX_LEASE_MS: "600000" });
    expect(c.jobMaxLeaseMs).toBe(600_000);
  });
});
