// RM-2 Task 4（plan §8 Step 1）：容器契约测试。
// 证明：Node 主版本 22；ABI 门禁先于 HTTP bind；DATABASE_PATH 供给数据库路径；
// 生产模式拒绝 :memory: 与数据根（DATA_ROOT，默认 /var/lib/osbornmodel）之外的任何路径
// （含相对路径、.. 逃逸、符号链接逃逸）；Dockerfile 固定不可变镜像 digest、
// 非 root 运行、挂载点可写、HEALTHCHECK 打 /ready、入口先跑 abi 门禁。
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, "..");

const tmp = mkdtempSync(join(tmpdir(), "rm2-container-"));
const dataRoot = join(tmp, "data-root");
const outsideDir = join(tmp, "outside");
mkdirSync(dataRoot, { recursive: true });
mkdirSync(outsideDir, { recursive: true });
// 符号链接逃逸夹具：dataRoot/link → outside
symlinkSync(outsideDir, join(dataRoot, "link"));

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const base = { BACKEND_API_KEY: "k" };
// RM-2 Gate B2：生产模式下 mock/缺省 provider 已是硬性拒绝（src/provider-guard.ts），
// 因此本文件的生产夹具必须配齐真实 provider，才能把失败面隔离到【数据库路径守卫】本身。
// 注：路径守卫在 loadConfig 的最前面执行、provider 守卫在最后，
// 所以下面所有"期望抛错"的用例仍然是因为路径原因抛错（其正则已点名 DATA_ROOT/绝对路径等）。
const realProviders = {
  PRIMARY_PROVIDER: "anthropic",
  PRIMARY_API_KEY: "pk",
  VERIFIER_PROVIDER: "openai-compat",
  VERIFIER_API_KEY: "vk",
  SEARCH_PROVIDER: "router",
  BRAVE_SEARCH_API_KEY: "bs",
};
const prod = { ...base, ...realProviders, NODE_ENV: "production", DATA_ROOT: dataRoot };

describe("Node 运行时契约", () => {
  // 工作包 1（RM-4 dependency + CI hygiene）：所有 Node 版本声明必须精确到 patch
  // 且完全一致。任何一个偏移都会让容器、CI runner、开发机三者出现难以复现的差异，
  // 也让 better-sqlite3 的 ABI 门禁失去意义。runtime.json 是唯一真相源。
  const PINNED_NODE = "22.23.1";

  it(`所有 Node 版本声明必须精确钉在 ${PINNED_NODE}（runtime.json / package.json engines / process.versions.node）`, () => {
    // 运行进程本身 —— 只有测试跑在 pin 上，其它断言才算数
    expect(process.versions.node).toBe(PINNED_NODE);
    // runtime.json 是 RM-1 ABI 门禁读取的规格
    const spec = JSON.parse(readFileSync(join(backendRoot, "runtime.json"), "utf8"));
    expect(spec.node).toBe(PINNED_NODE);
    // engines 精确匹配 —— 避免 npm 在意外 minor/patch 上"看起来能装"
    const pkg = JSON.parse(readFileSync(join(backendRoot, "package.json"), "utf8"));
    expect(pkg.engines.node).toBe(PINNED_NODE);
  });

  it("ABI 门禁先于 HTTP bind：index.ts 中 assertRuntime() 出现在 serve( 之前", () => {
    const src = readFileSync(join(backendRoot, "src", "index.ts"), "utf8");
    const gate = src.indexOf("assertRuntime()");
    const bind = src.indexOf("serve(");
    expect(gate).toBeGreaterThanOrEqual(0);
    expect(bind).toBeGreaterThan(gate);
  });
});

describe("DATABASE_PATH / DATA_ROOT 配置契约", () => {
  it("accepts the existing DeepSeek/Qwen cloud pair but rejects lookalike, local and alternate endpoints", () => {
    const fixture={...prod,DATABASE_PATH:join(dataRoot,'research.db'),PRIMARY_PROVIDER:'openai-compat',PRIMARY_MODEL:'deepseek-chat',PRIMARY_BASE_URL:'https://api.deepseek.com',VERIFIER_MODEL:'qwen-plus',VERIFIER_BASE_URL:'https://dashscope.aliyuncs.com/compatible-mode/v1'};
    expect(loadConfig(fixture).verifier.model).toBe('qwen-plus');
    for(const url of ['http://dashscope.aliyuncs.com/compatible-mode/v1','https://dashscope.aliyuncs.com.evil.test/compatible-mode/v1','https://dashscope.aliyuncs.com/other','https://localhost/v1'])expect(()=>loadConfig({...fixture,VERIFIER_BASE_URL:url})).toThrow(/approved cloud endpoint/);
  });
  it("closed-loopback persistence fixture requires test mode and retains the volume database path", () => {
    const fixture = {
      ...prod,
      DATABASE_PATH: join(dataRoot, "research.db"),
      PRIMARY_PROVIDER: "openai-compat",
      PRIMARY_BASE_URL: "http://127.0.0.1:9",
      VERIFIER_BASE_URL: "http://127.0.0.1:9",
      SEARCH_PROVIDER: "tavily",
      SEARCH_API_KEY: "ci-fixture-not-a-real-key",
    };
    expect(() => loadConfig(fixture)).toThrow(/approved cloud endpoint/);
    const cfg = loadConfig({ ...fixture, NODE_ENV: "test" });
    expect(cfg.production).toBe(false);
    expect(cfg.dbPath).toBe(fixture.DATABASE_PATH);
    expect(cfg.storageBackend).toBe("sqlite");
    expect(cfg.primary.baseUrl).toBe(fixture.PRIMARY_BASE_URL);
    expect(cfg.verifier.baseUrl).toBe(fixture.VERIFIER_BASE_URL);
    expect(cfg.search.provider).toBe("tavily");
  });

  it("DATABASE_PATH 供给数据库路径", () => {
    const cfg = loadConfig({ ...base, DATABASE_PATH: "/x/y/research.db" });
    expect(cfg.dbPath).toBe("/x/y/research.db");
  });

  it("DATABASE_PATH 优先于 legacy DB_PATH；无 DATABASE_PATH 时回退 DB_PATH", () => {
    expect(loadConfig({ ...base, DATABASE_PATH: "/a.db", DB_PATH: "/b.db" }).dbPath).toBe("/a.db");
    expect(loadConfig({ ...base, DB_PATH: "/b.db" }).dbPath).toBe("/b.db");
  });

  it("非生产模式下 :memory: 与任意路径照旧允许（Mac launchd 现状不受影响）", () => {
    expect(loadConfig({ ...base, DATABASE_PATH: ":memory:" }).dbPath).toBe(":memory:");
    expect(loadConfig(base).dbPath).toBe("./data/research.db");
  });
});

describe("生产模式数据根强制（fail-closed）", () => {
  it("数据根内的绝对路径 → 通过，且返回符号链接解析后的规范路径（缩小 TOCTOU 面：打开的就是校验过的实体路径）", () => {
    const cfg = loadConfig({ ...prod, DATABASE_PATH: join(dataRoot, "research.db") });
    expect(cfg.dbPath).toBe(join(realpathSync(dataRoot), "research.db"));
  });

  it("拒绝 :memory:", () => {
    expect(() => loadConfig({ ...prod, DATABASE_PATH: ":memory:" })).toThrow(/:memory:|内存/);
  });

  it("拒绝 file: URI（防 file::memory:?cache= 走私内存库）", () => {
    expect(() => loadConfig({ ...prod, DATABASE_PATH: "file::memory:?cache=shared" })).toThrow();
    expect(() => loadConfig({ ...prod, DATABASE_PATH: `file:${join(dataRoot, "a.db")}` })).toThrow();
  });

  it("拒绝数据根之外的绝对路径", () => {
    expect(() => loadConfig({ ...prod, DATABASE_PATH: join(outsideDir, "x.db") })).toThrow(/DATA_ROOT|数据根/);
  });

  it("拒绝 .. 逃逸", () => {
    expect(() =>
      loadConfig({ ...prod, DATABASE_PATH: join(dataRoot, "..", "outside", "x.db") }),
    ).toThrow(/DATA_ROOT|数据根/);
  });

  it("拒绝相对路径（生产必须显式绝对路径）", () => {
    expect(() => loadConfig({ ...prod, DATABASE_PATH: "data/research.db" })).toThrow(/绝对路径|absolute/);
  });

  it("拒绝符号链接逃逸（dataRoot/link → 根外目录）", () => {
    expect(() => loadConfig({ ...prod, DATABASE_PATH: join(dataRoot, "link", "x.db") })).toThrow(
      /DATA_ROOT|数据根/,
    );
  });

  it("拒绝把数据根本身当数据库文件", () => {
    expect(() => loadConfig({ ...prod, DATABASE_PATH: dataRoot })).toThrow();
  });

  it("数据根不存在（卷未挂载）→ fail-closed 拒绝启动", () => {
    expect(() =>
      loadConfig({ ...prod, DATA_ROOT: join(tmp, "not-mounted"), DATABASE_PATH: join(tmp, "not-mounted", "a.db") }),
    ).toThrow(/不存在|挂载|not mounted|does not exist/i);
  });

  it("DATA_ROOT 缺省为 /var/lib/osbornmodel", () => {
    // 本机/CI 不存在该目录 → 报错信息必须点名缺省数据根（证明缺省值生效）
    expect(() => loadConfig({ ...base, NODE_ENV: "production", DATABASE_PATH: "/var/lib/osbornmodel/research.db" }))
      .toThrow(/\/var\/lib\/osbornmodel/);
  });
});

describe("停机排水拒收新工作（checker P1：keep-alive 连接不得在 drain 后继续入队）", () => {
  it("draining（ready()=false）时 POST /jobs → 503 且不入队", async () => {
    const { Db } = await import("../src/db");
    const { createApp } = await import("../src/routes");
    const enqueued: string[] = [];
    const app = createApp({
      db: new Db(":memory:"),
      enqueue: (id) => { enqueued.push(id); },
      apiKey: "secret",
      ready: () => false,
    });
    const res = await app.request("/jobs", {
      method: "POST",
      headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
      body: JSON.stringify({ companyName: "Drain Co" }),
    });
    expect(res.status).toBe(503);
    expect(enqueued).toEqual([]);
  });
});

describe("Dockerfile 镜像契约", () => {
  const dockerfile = readFileSync(join(backendRoot, "Dockerfile"), "utf8");

  it("基础镜像钉死不可变 Node 22.23.1-slim digest（工作包 1：镜像基线跟 runtime.json 同步升级到 22.23.1/ABI 127）", () => {
    expect(dockerfile).toMatch(
      /^FROM node:22\.23\.1-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3\b/m,
    );
  });

  it("npm ci 安装、非 root 用户运行", () => {
    expect(dockerfile).toMatch(/npm ci/);
    expect(dockerfile).toMatch(/^USER node$/m);
  });

  it("可写挂载点 /var/lib/osbornmodel + DATABASE_PATH/DATA_ROOT env", () => {
    expect(dockerfile).toMatch(/\/var\/lib\/osbornmodel/);
    expect(dockerfile).toMatch(/DATA_ROOT=\/var\/lib\/osbornmodel/);
    expect(dockerfile).toMatch(/DATABASE_PATH=\/var\/lib\/osbornmodel\/research\.db/);
  });

  it("HEALTHCHECK 打 /ready", () => {
    expect(dockerfile).toMatch(/HEALTHCHECK[\s\S]*\/ready/);
  });

  it("镜像携带 runtime.json（RM-1 ABI 门禁的钉死规格）与 bridge-expiry.json（ADR-RM-003 烘焙到镜像）", () => {
    expect(dockerfile).toMatch(/runtime\.json/);
    expect(dockerfile).toMatch(/bridge-expiry\.json/);
  });

  it("入口先跑 abi/startup 门禁再起服务；无启动期工具下载", () => {
    expect(dockerfile).toMatch(/docker-entrypoint\.sh/);
    const entry = readFileSync(join(backendRoot, "docker-entrypoint.sh"), "utf8");
    const gate = entry.indexOf("abi-gate");
    const server = entry.indexOf("src/index.ts");
    expect(gate).toBeGreaterThanOrEqual(0);
    expect(server).toBeGreaterThan(gate);
    // 启动路径不得从网络拉工具：不允许 npx / npm install / curl | sh
    expect(entry).not.toMatch(/npx |npm install|curl /);
  });
});
