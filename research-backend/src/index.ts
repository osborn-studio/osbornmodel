import { serve } from "@hono/node-server";
import { hostname } from "node:os";
import { assertRuntime } from "./abi-check";
import { isBridgeExpired, loadBridgeExpiry } from "./bridge-expiry";
import { loadConfig } from "./config";
import { Db } from "./db";
import { installGracefulShutdown } from "./shutdown";
import { runJob } from "./pipeline/run";
import { buildLlm, buildSearch } from "./providers/router";
import { createSqliteCorpus, ResearchStoreProvider } from "./providers/search/sqlite-corpus";
import { fencedStorage } from "./queue/fenced-storage";
import { reconcileOrphanJobs } from "./queue/reconcile";
import { createSqliteQueue } from "./queue/sqlite-queue";
import { QueueWorkerPool } from "./queue/worker";
import { createApp } from "./routes";
import { initOrExit } from "./startup";

// RM-1：任何事之前先做运行时/ABI 门禁（runtime.json 钉死 + 原生 SQLite 驱动实载验证）。
// 不匹配 → exit(78)，launchd 不得带坏原生模块对外服务（见 docs/rm0/ 崩溃循环证据）。
assertRuntime();

// RM-1：其余子系统初始化全部 fail-closed —— 任一失败 → 一行 FATAL + exit(78)（见 startup.ts）。
// 覆盖：必需 provider 配置缺失（config）、SQLite 打开/建表失败（sqlite）、
// 研究沉淀库初始化（corpus）、任务队列（queue）。
const config = initOrExit("config", () => loadConfig());

// RM-2 / ADR-RM-003：桥到期规格烘焙在镜像内（bridge-expiry.json）。
// 非法/被篡改 → fail-closed 拒绝启动；到期判定按请求时求值（长驻进程跨过到期日即翻真）。
const bridgeExpiry = initOrExit("bridge-expiry", () => loadBridgeExpiry());

// RM-3A：这里**不再**调用 failInterrupted()。旧行为是每次启动把所有 queued/running
// 任务写死成 "服务重启，任务中断，请重新提交" —— 一次部署就报废用户正在跑的研究。
// 现在中断任务由持久化队列的租约恢复接回（见下面的 recoverExpiredLeases）。
const db = initOrExit("sqlite", () => new Db(config.dbPath));

const { primary, verifier, researchStore, search } = initOrExit("corpus", () => {
  const primary = buildLlm(config.primary);
  const verifier = buildLlm(config.verifier);
  // v2c：本地研究沉淀库经 corpus 端口工厂复用 JobStorage 的同一 SQLite 连接（RM-2：组合根不再触碰底层句柄）；
  // 作为 router 的最后一道兜底 + 实时结果写入沉淀
  const researchStore = createSqliteCorpus(db);
  const search = buildSearch(config.search, {
    store: new ResearchStoreProvider(researchStore),
    sink: (q, rs) => researchStore.ingest(rs, q),
  });
  return { primary, verifier, researchStore, search };
});

// RM-3A（ADR-RM-005 方案 C）：持久化队列。DDL 纯增量（只新增 job_queue），
// 既有 jobs/sections/reports 一行不动 —— 见 tests/queue-migration.test.ts 的零漂移证明。
const queue = initOrExit("queue", () =>
  createSqliteQueue(db, {
    defaultMaxAttempts: config.jobMaxAttempts,
    backoffBaseMs: config.jobBackoffBaseMs,
    backoffMaxMs: config.jobBackoffMaxMs,
    maxLeaseMs: config.jobMaxLeaseMs,
  }),
);

// 启动恢复：过期/孤儿租约回到**可认领**（不是判失败）。上一次是优雅停机的话，
// 排空时租约已经交还，这里通常是 0；上一次是 kill -9 / OOM / 断电的话，
// 这里把租约已过期的任务接回来继续跑。
const recovered = initOrExit("queue-recovery", () => queue.recoverExpiredLeases());

// 孤儿对账：接住 RM-3A 之前留下的 queued/running 历史行（运行期的孤儿口子已经
// 在源头堵上 —— POST /jobs 把两次写放进同一个事务）。**对账永远不判失败**：
// 至少一次投递语义下重跑是安全的，静默判死用户的任务不是。超过单次上限的
// 原样留着，下次启动继续推进。
const reconciled = initOrExit("queue-reconcile", () =>
  reconcileOrphanJobs(db, queue, { maxAdopt: config.jobReconcileMaxAdopt }),
);
if (reconciled.skipped > 0) {
  console.error(
    `[queue] ${reconciled.skipped} orphan job(s) exceeded this boot's adoption cap (${config.jobReconcileMaxAdopt}) — left untouched, will be adopted on a later boot`,
  );
}

// 本实例标识：排空时按它交还自己持有的租约（同一主机上多进程也不会互相误伤）。
const instanceId = `${hostname()}#${process.pid}`;

const pool = initOrExit(
  "queue-worker",
  () =>
    new QueueWorkerPool({
      queue,
      owner: instanceId,
      concurrency: config.jobConcurrency,
      leaseMs: config.jobLeaseMs,
      // 交付语义 at-least-once：任务体可能被执行一次以上（进程被 kill -9 后租约过期重投）。
      // runJob 是可重复执行的 —— section/report 都是 upsert，重跑只会覆盖出同样的行。
      run: async (lease, signal) => {
        // signal：租约丢失或停机排空时触发 —— runJob 会在每个写点之前检查它，
        // 保证一个已经失去写权的执行不再往业务表里写（见 pipeline/run.ts）。
        // fencedStorage：**数据库级** fencing —— 每个业务写都与"我是否仍持有本租约"
        // 在同一个事务里判定，租约已失就抛 LeaseLostError 并整笔回滚。
        // abort signal 只是快路径（让任务体尽早自觉停手），最后一道闸在数据库上。
        await runJob(lease.jobId, {
          db: fencedStorage(db, queue, lease.leaseId),
          primary, verifier, search, jobTimeoutMs: config.jobTimeoutMs, abort: signal,
        });
        // runJob 自己把成败落到 jobs 行上（它从不抛），因此这里读回业务状态作为投递结果。
        const job = db.getJob(lease.jobId);
        if (job?.status === "done") return { status: "done" };
        return { status: "failed", error: job?.error ?? "任务未完成且未记录错误" };
      },
      onRetry: (lease) => {
        // 重投窗口内把业务行改回排队态：否则用户会在两次投递之间看到一个假的"失败"。
        db.updateJob(lease.jobId, { status: "queued", stage: null, error: null });
      },
      onStale: (lease) => {
        // 本次执行的结论已作废（租约被接管/任务被取消）：不改任何业务状态，
        // 交给真正持有租约的那一方收尾。
        console.error(`[queue] stale lease on ${lease.jobId} — result discarded (at-least-once)`);
      },
      onDeadLetter: (lease, error) => {
        // 死信 = 真正的终态失败，保留最后一次错误给用户。
        db.updateJob(lease.jobId, { status: "failed", error });
      },
      onError: (e, ctx) => console.error(`[queue] ${ctx}: ${e instanceof Error ? e.message : String(e)}`),
    }),
);
pool.start();

// RM-1 就绪语义：init 全同步、serve() 最后才 listen，因此 serve() 之后同步置 true；
// 任何 HTTP 请求可达时子系统必已全部初始化，/ready 的 503 只可能出现在（未来引入的）异步 init 窗口。
let isReady = false;
const app = createApp({
  db,
  // RM-3A：入队 = 往 job_queue 写一行。**本调用返回时任务已落盘**，
  // 此刻断电也不会丢；随后 notify() 只是省掉一个轮询周期的延迟。
  enqueue: (id, idempotencyKey) => {
    const job = db.getJob(id);
    const outcome = queue.enqueue({ jobId: id, payload: job?.input_json ?? "{}", idempotencyKey });
    if (!outcome.deduplicated) pool.notify();
    return outcome;
  },
  cancel: (id) => db.transaction(() => {
    const cancelled = queue.cancel(id);
    if (cancelled) db.updateJob(id, { status: "cancelled", stage: null, error: null });
    return cancelled;
  }),
  queueStatus: (id) => queue.get(id),
  apiKey: config.backendApiKey,
  primary,
  search,
  ready: () => isReady,
  bridgeExpired: () => isBridgeExpired(bridgeExpiry, new Date()),
});

const server = serve({ fetch: app.fetch, port: config.port });
isReady = true;

// RM-2 Task 4 + RM-3A：SIGTERM 优雅停机 —— 先停收新工作（ready 翻 503、POST /jobs 拒收
// + 停收新连接），再做**任务级排空**：停止认领新任务，给在途任务 jobDrainGraceMs 收尾，
// 然后把仍在手的租约交还队列（回到可认领，绝不判失败）。在途连接收尾且排空结束后 exit(0)，
// 超时强杀 exit(1)。
// checker P2 处置：handler 安装与 serve() 在同一同步 tick 内，Node 信号回调要等事件循环
// 转起来才会派发，因此不存在"已 listen 但 handler 未装"的可观测窗口；不做代码改动。
installGracefulShutdown({
  server,
  onDraining: () => {
    isReady = false;
    return pool.drain(config.jobDrainGraceMs);
  },
});
console.log(
  `research-backend :${config.port} · primary=${primary.name}/${config.primary.model} · verifier=${verifier.name}/${config.verifier.model} · search=${search?.name ?? "none"} · concurrency=${config.jobConcurrency} · corpus=${researchStore.count()} · queue=${JSON.stringify(queue.stats())} recovered=${recovered} adopted=${reconciled.adopted.length} deferred=${reconciled.skipped} instance=${instanceId}`,
);
