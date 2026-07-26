// RM-2 Gate B2 阻塞缺陷（ledger `rm2-BLOCKER-mock-provider-not-fail-closed`）：
// `PRIMARY_PROVIDER` / `VERIFIER_PROVIDER` 未设置时代码默认 "mock"，而既有断言只在
// 「配置自相矛盾」（点名了 provider 却没给 key）时触发，对「配置被省略」永不触发。
// 后果（生产实测）：无任何 provider 配置的容器 /ready 返回 200 {"ready":true}、
// 外部探活满意，却在把 MOCK 假研究当作真实金融分析对外提供。
// 本文件先失败后实现：生产模式（NODE_ENV=production，与 db-path-guard.ts 同一信号）下
// mock/缺省 provider 必须是硬性启动拒绝；非生产（测试/本地）行为一字不改。
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EX_CONFIG } from "../src/abi-check";
import { loadConfig } from "../src/config";
import { assertProductionProviders } from "../src/provider-guard";
import { initOrExit } from "../src/startup";

const base = { BACKEND_API_KEY: "k" };
// 生产夹具：数据库路径守卫与 provider 守卫是两个独立关注点，这里给一个必定合法的
// DATA_ROOT/DATABASE_PATH，使失败只可能来自 provider 守卫。
const realProviders = {
  PRIMARY_PROVIDER: "anthropic",
  PRIMARY_API_KEY: "pk",
  VERIFIER_PROVIDER: "openai-compat",
  VERIFIER_API_KEY: "vk",
  SEARCH_PROVIDER: "router",
  BRAVE_SEARCH_API_KEY: "bs",
};

// 生产模式下 db-path-guard 要求 DATABASE_PATH 落在已挂载的 DATA_ROOT 内；
// 用真实临时目录满足它，从而隔离出 provider 守卫。
const tmp = mkdtempSync(join(tmpdir(), "rm2-provider-guard-"));
const dataRoot = join(tmp, "data-root");
mkdirSync(dataRoot, { recursive: true });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const prod = {
  ...base,
  NODE_ENV: "production",
  DATA_ROOT: dataRoot,
  DATABASE_PATH: join(dataRoot, "research.db"),
};

describe("assertProductionProviders（纯函数：生产模式 provider 守卫）", () => {
  it("LLM provider 未设置（会默认 mock）→ 抛错并点名该变量", () => {
    expect(() => assertProductionProviders({ PRIMARY_PROVIDER: undefined })).toThrow(/PRIMARY_PROVIDER/);
    expect(() => assertProductionProviders({ PRIMARY_PROVIDER: "anthropic", VERIFIER_PROVIDER: undefined }))
      .toThrow(/VERIFIER_PROVIDER/);
  });

  it("LLM provider 显式 mock → 抛错并点名该变量", () => {
    expect(() => assertProductionProviders({ PRIMARY_PROVIDER: "mock" })).toThrow(/PRIMARY_PROVIDER/);
    expect(() => assertProductionProviders({ PRIMARY_PROVIDER: "anthropic", VERIFIER_PROVIDER: "mock" }))
      .toThrow(/VERIFIER_PROVIDER/);
  });

  it("大小写/空白伪装（' MoCk '）不得绕过守卫", () => {
    expect(() => assertProductionProviders({ PRIMARY_PROVIDER: " MoCk " })).toThrow(/PRIMARY_PROVIDER/);
    expect(() => assertProductionProviders({ PRIMARY_PROVIDER: "MOCK" })).toThrow(/PRIMARY_PROVIDER/);
    expect(() => assertProductionProviders({ PRIMARY_PROVIDER: "  " })).toThrow(/PRIMARY_PROVIDER/);
  });

  it("真实 provider + 真实搜索链 → 放行", () => {
    expect(() =>
      assertProductionProviders({
        PRIMARY_PROVIDER: "anthropic",
        VERIFIER_PROVIDER: "openai-compat",
        SEARCH_PROVIDER: "router",
      }),
    ).not.toThrow();
  });

  it("搜索 provider 为 mock / none / 无 key 缺省 → 抛错并点名 SEARCH_PROVIDER", () => {
    const ok = { PRIMARY_PROVIDER: "anthropic", VERIFIER_PROVIDER: "anthropic" };
    expect(() => assertProductionProviders({ ...ok, SEARCH_PROVIDER: "mock" })).toThrow(/SEARCH_PROVIDER/);
    expect(() => assertProductionProviders({ ...ok, SEARCH_PROVIDER: "none" })).toThrow(/SEARCH_PROVIDER/);
    // 未设置且无任何搜索 key ⇒ 代码级默认解析为 "none" ⇒ 同样拒绝
    expect(() => assertProductionProviders({ ...ok, SEARCH_PROVIDER: undefined })).toThrow(/SEARCH_PROVIDER/);
  });
});

describe("loadConfig：生产模式 mock provider = 硬性拒绝（fail-closed）", () => {
  it("生产 + 完全没有 provider 配置（实测的 fail-open 场景）→ 抛错点名 PRIMARY_PROVIDER", () => {
    expect(() => loadConfig({ ...prod })).toThrow(/PRIMARY_PROVIDER/);
  });

  it("生产 + PRIMARY_PROVIDER=mock → 抛错点名 PRIMARY_PROVIDER", () => {
    expect(() => loadConfig({ ...prod, PRIMARY_PROVIDER: "mock" })).toThrow(/PRIMARY_PROVIDER/);
  });

  it("生产 + VERIFIER 缺省/为 mock（primary 真实）→ 抛错点名 VERIFIER_PROVIDER", () => {
    expect(() => loadConfig({ ...prod, PRIMARY_PROVIDER: "anthropic", PRIMARY_API_KEY: "pk" }))
      .toThrow(/VERIFIER_PROVIDER/);
    expect(() =>
      loadConfig({ ...prod, PRIMARY_PROVIDER: "anthropic", PRIMARY_API_KEY: "pk", VERIFIER_PROVIDER: "mock" }),
    ).toThrow(/VERIFIER_PROVIDER/);
  });

  it("生产 + 无搜索能力（SEARCH_PROVIDER 缺省解析为 none）→ 抛错点名 SEARCH_PROVIDER", () => {
    const noSearch = { ...prod, ...realProviders } as Record<string, string | undefined>;
    delete noSearch.SEARCH_PROVIDER;
    delete noSearch.BRAVE_SEARCH_API_KEY;
    expect(() => loadConfig(noSearch)).toThrow(/SEARCH_PROVIDER/);
  });

  it("生产 + 全套真实配置 → 正常返回（守卫不得误伤合法生产配置）", () => {
    const cfg = loadConfig({ ...prod, ...realProviders });
    expect(cfg.production).toBe(true);
    expect(cfg.primary.provider).toBe("anthropic");
    expect(cfg.verifier.provider).toBe("openai-compat");
    expect(cfg.search.provider).toBe("router");
  });

  it("生产 + legacy tavily 搜索（有 key）→ 放行（守卫只拒 mock/none）", () => {
    const cfg = loadConfig({
      ...prod,
      PRIMARY_PROVIDER: "anthropic",
      PRIMARY_API_KEY: "pk",
      VERIFIER_PROVIDER: "anthropic",
      VERIFIER_API_KEY: "vk",
      SEARCH_PROVIDER: "tavily",
      SEARCH_API_KEY: "tv",
    });
    expect(cfg.search.provider).toBe("tavily");
  });
});

describe("非生产行为一字不改（测试/本地开发 mock 仍是便利默认）", () => {
  it("NODE_ENV 未设置：provider 默认 mock、搜索默认 none —— 与守卫落地前完全一致", () => {
    const c = loadConfig({ ...base });
    expect(c.production).toBe(false);
    expect(c.primary.provider).toBe("mock");
    expect(c.verifier.provider).toBe("mock");
    expect(c.search.provider).toBe("none");
    expect(c.dbPath).toBe("./data/research.db");
  });

  it("NODE_ENV=test / development：显式 mock 依旧放行", () => {
    for (const NODE_ENV of ["test", "development", "staging"]) {
      const c = loadConfig({ ...base, NODE_ENV, PRIMARY_PROVIDER: "mock", VERIFIER_PROVIDER: "mock", SEARCH_PROVIDER: "mock" });
      expect(c.primary.provider).toBe("mock");
      expect(c.search.provider).toBe("mock");
    }
  });
});

describe("与 initOrExit 集成：一行 FATAL + exit 78（与 abi-check/startup 同风格）", () => {
  it("生产 + 无 provider 配置 → [startup] FATAL config … PRIMARY_PROVIDER … exit 78", () => {
    const logs: string[] = [];
    const exits: number[] = [];
    expect(() =>
      initOrExit("config", () => loadConfig({ ...prod }), {
        log: (m) => logs.push(m),
        exit: ((code: number) => {
          exits.push(code);
          throw new Error(`__exit_${code}__`);
        }) as (code: number) => never,
      }),
    ).toThrow("__exit_78__");
    expect(exits).toEqual([EX_CONFIG]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("[startup] FATAL config");
    expect(logs[0]).toContain("PRIMARY_PROVIDER");
    expect(logs[0]).toContain(`exit ${EX_CONFIG}`);
  });
});
