import { serve } from "@hono/node-server";
import { loadConfig } from "./config";
import { Db } from "./db";
import { runJob } from "./pipeline/run";
import { buildLlm, buildSearch } from "./providers/router";
import { ResearchStore, ResearchStoreProvider } from "./providers/search/research-store";
import { JobQueue } from "./queue";
import { createApp } from "./routes";

const config = loadConfig();
const db = new Db(config.dbPath);
db.failInterrupted(); // 重启恢复：中断任务判失败

const primary = buildLlm(config.primary);
const verifier = buildLlm(config.verifier);
// v2c：本地研究沉淀库复用同一 better-sqlite3 句柄；作为 router 的最后一道兜底 + 实时结果写入沉淀
const researchStore = new ResearchStore(db.raw);
const search = buildSearch(config.search, {
  store: new ResearchStoreProvider(researchStore),
  sink: (q, rs) => researchStore.ingest(rs, q),
});

const queue = new JobQueue(
  (jobId) => runJob(jobId, { db, primary, verifier, search, jobTimeoutMs: config.jobTimeoutMs }),
  config.jobConcurrency,
);

const app = createApp({ db, enqueue: (id) => queue.enqueue(id), apiKey: config.backendApiKey, primary, search });

serve({ fetch: app.fetch, port: config.port });
console.log(
  `research-backend :${config.port} · primary=${primary.name}/${config.primary.model} · verifier=${verifier.name}/${config.verifier.model} · search=${search?.name ?? "none"} · concurrency=${config.jobConcurrency} · corpus=${researchStore.count()}`,
);
