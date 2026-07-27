// RM-3A / codex review round 1 的 P1：孤儿任务对账。
//
// 为什么需要它：`POST /jobs` 先写 jobs 行、再写 job_queue 行，是两次独立的写。
// 中间进程被 kill -9、或 enqueue 抛冲突，就留下一个 status=queued 却没有队列条目的
// jobs 行 —— 既不可认领，也永远到不了终态。删掉 failInterrupted() 之后，
// 历史遗留的 queued/running 行也是同一种孤儿。什么都不做的话，用户看到的是一个
// 永远"排队中"的僵尸，那比旧实现（至少会判失败）更糟。
//
// 三条规则，刻意有界：
//   1) 队列里已经有条目 → 队列是权威，一律不碰（哪怕它已 done/dead/cancelled）；
//   2) 无条目且仍在恢复窗口内 → 收编进队列继续跑；
//   3) 无条目且已超出恢复窗口，或 created_at 不可解析 → 判失败并写明原因。
// 第 3 条是刻意的：没有它，一次部署会把半年前的僵尸任务全部复活，真的去烧 LLM 额度。
import type { JobStorage } from "../storage/port";
import type { QueueAdapter } from "./port";

/** 超窗孤儿的终态错误文案。与旧的 failInterrupted 文案不同——那条已彻底删除。 */
export const OUT_OF_WINDOW_ERROR = "任务在服务中断期间丢失且已超出恢复窗口，请重新提交";

export interface ReconcileOptions {
  /** 判定年龄用的当前时刻（epoch ms）。 */
  now: number;
  /** 恢复窗口：created_at 早于 now - maxAgeMs 的孤儿不再复活。 */
  maxAgeMs: number;
}

export interface ReconcileResult {
  /** 被收编进队列、将继续执行的任务。 */
  adopted: string[];
  /** 超出恢复窗口、被判失败的任务。 */
  expired: string[];
}

export function reconcileOrphanJobs(
  storage: JobStorage,
  queue: QueueAdapter,
  opts: ReconcileOptions,
): ReconcileResult {
  const out: ReconcileResult = { adopted: [], expired: [] };
  for (const job of storage.listUnfinishedJobs()) {
    if (queue.get(job.id)) continue; // 规则 1：队列是权威

    const created = Date.parse(job.created_at);
    const tooOld = !Number.isFinite(created) || opts.now - created > opts.maxAgeMs;
    if (tooOld) {
      // 规则 3。时间戳不可解析也走这条：年龄未知的任务绝不复活。
      storage.updateJob(job.id, { status: "failed", error: OUT_OF_WINDOW_ERROR });
      out.expired.push(job.id);
      continue;
    }

    // 规则 2。enqueue 幂等，因此本函数重复执行不会重复收编。
    queue.enqueue({ jobId: job.id, payload: job.input_json ?? "{}" });
    if (job.status === "running") {
      // 没有 worker 在跑它了，留着 running 是在骗用户。
      storage.updateJob(job.id, { status: "queued", stage: null, error: null });
    }
    out.adopted.push(job.id);
  }
  return out;
}
