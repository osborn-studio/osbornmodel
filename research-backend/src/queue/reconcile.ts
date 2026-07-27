// RM-3A / codex review 的孤儿任务对账。
//
// 背景：`POST /jobs` 曾经先写 jobs 行、再写 job_queue 行（两次独立的写），
// 中间失败就留下一个既不可认领也到不了终态的僵尸。**这个口子已经在源头堵上**：
// routes.ts 现在把两次写放进同一个 JobStorage 事务（round 2 的 P1）。
// 于是对账剩下的唯一职责是：接住 RM-3A 之前留下的历史 queued/running 行。
//
// 策略（round 2 修订）：
//   1) 队列里已有条目 → 队列是权威，一律不碰（哪怕它已 done/dead/cancelled）；
//   2) 否则一律收编进队列。**对账永远不写 failed。**
//      round 1 的版本按 created_at 判超窗、超窗即判失败 —— codex 说得对：
//      那只是换了个名字的 failInterrupted，一个正当的老任务只要在部署前丢了
//      队列行就被永久判死。至少一次投递语义下重跑是安全的（章节/报告都是 upsert），
//      而静默判死用户的任务不是。"复活老任务烧额度"的担忧由投递上限 + 死信兜住。
//   3) 单次收编条数有上限，超出的**原样留着**、只告警，下次启动继续推进 ——
//      有界（不会拖垮启动）、单调（每次都往前走）、不破坏任何东西。
//
// 整个对账跑在一个写事务里：检查与写入之间不存在 TOCTOU 窗口。
import type { JobStorage } from "../storage/port";
import type { QueueAdapter } from "./port";

/** 单次启动最多收编多少条。够大到覆盖真实积压，够小到不会让启动无限期挂住。 */
export const DEFAULT_MAX_ADOPT = 1_000;

export interface ReconcileOptions {
  maxAdopt?: number;
}

export interface ReconcileResult {
  /** 被收编进队列、将继续执行的任务。 */
  adopted: string[];
  /** 因为超出单次上限而**留到下次**的孤儿数量（既没收编也没改动）。 */
  skipped: number;
}

export function reconcileOrphanJobs(
  storage: JobStorage,
  queue: QueueAdapter,
  opts: ReconcileOptions = {},
): ReconcileResult {
  const maxAdopt = Math.max(1, opts.maxAdopt ?? DEFAULT_MAX_ADOPT);
  return storage.transaction(() => {
    const out: ReconcileResult = { adopted: [], skipped: 0 };
    for (const job of storage.listUnfinishedJobs()) {
      if (queue.get(job.id)) continue; // 规则 1：队列是权威
      if (out.adopted.length >= maxAdopt) {
        out.skipped++; // 规则 3：留到下次，绝不判失败
        continue;
      }
      // 规则 2。enqueue 幂等，因此重复执行不会重复收编。
      queue.enqueue({ jobId: job.id, payload: job.input_json ?? "{}" });
      if (job.status === "running") {
        // 没有 worker 在跑它了，留着 running 是在骗用户。
        storage.updateJob(job.id, { status: "queued", stage: null, error: null });
      }
      out.adopted.push(job.id);
    }
    return out;
  });
}
