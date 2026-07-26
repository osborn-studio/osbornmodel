import { serve } from "@hono/node-server";
import { assertRuntime } from "./abi-check";
import { loadConfig } from "./config";
import { Db } from "./db";
import { runJob } from "./pipeline/run";
import { buildLlm, buildSearch } from "./providers/router";
import { createSqliteCorpus, ResearchStoreProvider } from "./providers/search/sqlite-corpus";
import { JobQueue } from "./queue";
import { createApp } from "./routes";
import { initOrExit } from "./startup";

// RM-1：任何事之前先做运行时/ABI 门禁（runtime.json 钉死 + 原生 SQLite 驱动实载验证）。
// 不匹配 → exit(78)，launchd 不得带坏原生模块对外服务（见 docs/rm0/ 崩溃循环证据）。
assertRuntime();

// RM-1：其余子系统初始化全部 fail-closed —— 任一失败 → 一行 FATAL + exit(78)（见 startup.ts）。
// 覆盖：必需 provider 配置缺失（config）、SQLite 打开/建表失败（sqlite）、
// 研究沉淀库初始化（corpus）、任务队列（queue）。
const config = initOrExit("config", () => loadConfig());
const db = initOrExit("sqlite", () => {
  const d = new Db(config.dbPath);
  d.failInterrupted(); // 重启恢复：中断任务判失败
  return d;
});

const { primary, verifier, researchStore, search } = initOrExit("corpus", () => {
  const primary = buildLlm(config.primary);
  const verifier = buildLlm(config.verifier);
  // v2c：本地研究沉淀库经 corpus 端口工厂复用 JobStorage 的同一 SQLite 连接（RM-2：组合根不再触碰 raw 句柄）；
  // 作为 router 的最后一道兜底 + 实时结果写入沉淀
  const researchStore = createSqliteCorpus(db);
  const search = buildSearch(config.search, {
    store: new ResearchStoreProvider(researchStore),
    sink: (q, rs) => researchStore.ingest(rs, q),
  });
  return { primary, verifier, researchStore, search };
});

const queue = initOrExit(
  "queue",
  () =>
    new JobQueue(
      (jobId) => runJob(jobId, { db, primary, verifier, search, jobTimeoutMs: config.jobTimeoutMs }),
      config.jobConcurrency,
    ),
);

// RM-1 就绪语义：init 全同步、serve() 最后才 listen，因此 serve() 之后同步置 true；
// 任何 HTTP 请求可达时子系统必已全部初始化，/ready 的 503 只可能出现在（未来引入的）异步 init 窗口。
let isReady = false;
const app = createApp({
  db,
  enqueue: (id) => queue.enqueue(id),
  apiKey: config.backendApiKey,
  primary,
  search,
  ready: () => isReady,
});

serve({ fetch: app.fetch, port: config.port });
isReady = true;
console.log(
  `research-backend :${config.port} · primary=${primary.name}/${config.primary.model} · verifier=${verifier.name}/${config.verifier.model} · search=${search?.name ?? "none"} · concurrency=${config.jobConcurrency} · corpus=${researchStore.count()}`,
);
