// RM-3A / codex review round 2 的 P1：业务写的**数据库级** fencing。
//
// 队列侧的 fencing token 只挡得住"僵尸 worker 提交队列状态"；AbortSignal 只是
// 协作式检查 —— 一个卡在 provider 调用里、或者心跳恰好抛异常的僵尸 worker，
// 仍然可能在租约被接管之后写进业务表，把新 owner 的结果盖掉。
//
// 这一层把每个**写**方法包成 `transaction(() => { 校验租约; 写 })`。
// JobStorage.transaction 用 BEGIN IMMEDIATE，写锁在校验之前就到手，
// 因此"校验通过但写入时租约已失"这个窗口在数据库层面不存在。
// 租约已失时抛 LeaseLostError，整笔事务回滚，一个字节都落不了盘。
//
// 读一律放行：读不会破坏任何东西，而且 runJob 需要读回自己的任务行。
import type { FreshDataRunInput, JobPatch, JobRow, JobStorage, SectionRow } from "../storage/port";
import type { QueueAdapter } from "./port";

export class LeaseLostError extends Error {
  readonly code = "LEASE_LOST" as const;
  constructor(readonly leaseId: string) {
    super("租约已失效（过期被接管 / 任务被取消），本次执行不再拥有写权");
    this.name = "LeaseLostError";
  }
}

/**
 * 返回一个只在持有 leaseId 时才允许写的 JobStorage 视图。
 * 业务代码（runJob）拿到的就是它，因此流水线本身完全不需要知道租约的存在。
 */
export function fencedStorage(storage: JobStorage, queue: QueueAdapter, leaseId: string): JobStorage {
  const fenced = <T>(write: () => T): T =>
    storage.transaction(() => {
      if (!queue.holdsLease(leaseId)) throw new LeaseLostError(leaseId);
      return write();
    });

  return {
    // ── 写：全部经过 fence
    createResearchJob: (t, title, input, ownerId) => fenced(() => storage.createResearchJob(t, title, input, ownerId)),
    createJob: (company, notes) => fenced(() => storage.createJob(company, notes)),
    updateJob: (id: string, patch: JobPatch) => fenced(() => storage.updateJob(id, patch)),
    saveSection: (s: SectionRow) => fenced(() => storage.saveSection(s)),
    saveReport: (jobId: string, html: string) => fenced(() => storage.saveReport(jobId, html)),
    saveFreshDataRun: (run: FreshDataRunInput) => fenced(() => storage.saveFreshDataRun(run)),
    // ── 读：直通（读不破坏任何东西，且 runJob 要读回自己的任务行）
    getJob: (id: string): JobRow | undefined => storage.getJob(id),
    listJobs: (taskType?: string, limit?: number, ownerId?: string) => storage.listJobs(taskType, limit, ownerId),
    listUnfinishedJobs: () => storage.listUnfinishedJobs(),
    listSections: (jobId: string) => storage.listSections(jobId),
    getReport: (jobId: string) => storage.getReport(jobId),
    listFreshDataRuns: (entity?: string, limit?: number) => storage.listFreshDataRuns(entity, limit),
    transaction: <T>(fn: () => T): T => storage.transaction(fn),
    health: () => storage.health(),
  };
}
