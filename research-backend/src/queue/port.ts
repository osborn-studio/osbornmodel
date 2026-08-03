// RM-3A（ADR-RM-005 方案 C）：持久化任务队列端口（QueueAdapter）。
//
// 本文件只有类型与契约，不含任何数据库驱动细节 —— 与 storage/port.ts 同一风格。
// 现阶段唯一实现是 ./sqlite-queue.ts；RM-3B 引入 PostgreSQL 时业务层与 worker 池
// 一行都不用改，只换一个实现。业务代码一律面向本端口编程。
//
// ── 交付语义（必须原样理解，别自行加戏）─────────────────────────────────────
// **at-least-once + 幂等提交**。任务体（网络请求 / LLM 调用）可能被合法地执行
// 一次以上：worker 进程被 kill -9 之后，租约过期，任务会被重新投递，而它上一次
// 已经发出去的副作用无法回滚。因此：
//   * 绝不承诺、也不得在文档或注释里暗示 exactly-once；
//   * 结果提交必须是幂等的（saveSection / saveReport 都是 upsert，重复跑同一个
//     任务只会覆盖出同样的行）；
//   * complete() 对同一个租约重复调用是安全的，第二次返回 already-committed。
//
// ── 时钟 ────────────────────────────────────────────────────────────────────
// 所有时间都是 epoch 毫秒。实现默认使用**数据库自己的时钟**（SQLite unixepoch），
// 而不是各 worker 进程的本地时钟 —— 这样即便将来 worker 分散在多台机器上，
// 租约到期判定也只依赖一个时钟源，机器间时钟漂移不构成正确性因素。
// 墙钟本身不保证单调：向前跳会让租约提前到期（安全，fencing token 兜底），
// 向后跳只会推迟回收（安全，代价是恢复变慢）。

/**
 * 队列条目状态机：
 *   queued  --claim-->  leased  --complete-->  done          （终态）
 *                          |  --fail(未到上限)--> queued      （退避后重投）
 *                          |  --fail(已到上限)--> dead        （终态：死信）
 *                          |  --租约过期/releaseOwned--> queued
 *   queued|leased --cancel--> cancelled                        （终态）
 * `failed` 保留给"整条队列被外部判定为失败"的将来用途，当前实现不会产生它。
 */
export type QueueState = "queued" | "leased" | "done" | "failed" | "dead" | "cancelled";

export interface EnqueueInput {
  /** 业务任务 id（jobs.id）。同一个 jobId 重复入队是幂等的。 */
  jobId: string;
  /** 任务载荷。队列不解释它，只在 idempotency 比对时按字节相等判定。 */
  payload: string;
  /** 可选幂等键。语义见 IdempotencyConflictError 与 QueueAdapter.enqueue。 */
  idempotencyKey?: string;
  /** 最早可执行时刻（epoch ms）。缺省 = 现在。延迟/定时执行经此表达。 */
  runAt?: number;
  /** 本任务的投递次数上限。缺省 = 适配器构造时的 defaultMaxAttempts。 */
  maxAttempts?: number;
}

export interface EnqueueOutcome {
  /** 实际生效的任务 id：命中幂等键时是**既有**任务的 id，不是本次传入的。 */
  jobId: string;
  /** true = 命中了既有条目（幂等键相同且载荷一致，或同一个 jobId 重复入队）。 */
  deduplicated: boolean;
}

export interface Lease {
  jobId: string;
  payload: string;
  /** 1 起算的投递序号（= 认领后的 attempts）。 */
  attempt: number;
  maxAttempts: number;
  /**
   * fencing token。heartbeat / complete / fail 都必须带上它，
   * 只有与条目当前 lease_id 完全相同才被接受 —— 这就是"僵尸 worker"
   * （租约已过期、任务已被别人接管）无法污染新一轮执行的原因。
   */
  leaseId: string;
  leasedUntil: number;
  owner: string;
}

export interface QueueEntry {
  jobId: string;
  payload: string;
  state: QueueState;
  attempts: number;
  maxAttempts: number;
  nextRunAt: number;
  leaseId: string | null;
  owner: string | null;
  leasedUntil: number | null;
  lastError: string | null;
  idempotencyKey: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface QueueStats {
  queued: number;
  leased: number;
  done: number;
  failed: number;
  dead: number;
  cancelled: number;
}

/** complete() 的结果。三态都不抛异常，调用方按值分支即可。 */
export type CommitResult =
  /** 本次调用真正把条目推进到 done。 */
  | "committed"
  /** 同一个租约的重复提交（幂等）。条目已是 done，未产生新的写。 */
  | "already-committed"
  /** 租约已失效（过期被接管 / 任务被取消 / leaseId 伪造）。本次提交被忽略。 */
  | "stale-lease";

export type FailureOutcome =
  | { outcome: "retry"; attempt: number; nextRunAt: number }
  | { outcome: "dead-letter"; attempt: number }
  | { outcome: "stale-lease" };

/**
 * 同一个 idempotencyKey 被用于**不同**载荷。
 *
 * 刻意不做"静默复用既有任务"（会让调用方以为新参数生效了），
 * 也不做"静默覆盖载荷"（会让已在跑的任务参数被掉包）—— 一律抛类型化冲突，
 * 由调用方决定换键还是改参数。
 */
export class IdempotencyConflictError extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT" as const;
  constructor(
    readonly idempotencyKey: string,
    readonly existingJobId: string,
    reason = "已绑定其它任务或载荷不同",
  ) {
    super(`idempotency key "${idempotencyKey}"：${reason}（既有任务 ${existingJobId}）`);
    this.name = "IdempotencyConflictError";
  }
}

/**
 * 同一个 jobId 被用于**不同**载荷。
 *
 * jobId 是队列条目的主键，一个任务的载荷在创建时就定死。带着不同载荷再次入队
 * 说明调用方以为自己在改参数 —— 静默返回既有条目会让它误以为新参数生效了
 * （codex review round 1 的 P1）。一律抛，由调用方决定换 jobId 还是别改。
 */
export class PayloadConflictError extends Error {
  readonly code = "PAYLOAD_CONFLICT" as const;
  constructor(readonly jobId: string) {
    super(`任务 ${jobId} 已入队，且本次载荷与既有载荷不同`);
    this.name = "PayloadConflictError";
  }
}

export interface QueueAdapter {
  /**
   * 持久入队。**本方法返回的瞬间条目已经落盘** —— 此刻进程被 kill -9 也不会丢。
   *
   * 幂等键语义：
   *   * 同键 + 同载荷 → 返回既有任务（deduplicated: true），不新建；
   *   * 同键 + 不同载荷 → 抛 IdempotencyConflictError；
   *   * 无键 → 永不去重（同一 jobId 重复入队除外，那按 jobId 幂等）。
   *
   * jobId 已存在时（codex review round 1 的 P1：这条路径原本会先于幂等校验直接返回）：
   *   * 载荷不同 → 抛 PayloadConflictError；
   *   * 传了幂等键但与该条目当前绑定的键不同（含"该条目根本没绑键"）→
   *     抛 IdempotencyConflictError，且**不会**把新键事后偷偷绑上去；
   *   * 三者全一致才算干净的幂等重放。
   *
   * 保留窗口：**等于队列条目本身的存续期**。RM-3A 不做任何自动清理，
   * 因此一个幂等键在库的生命周期内都被占用；需要释放时由运维显式调用
   * purgeTerminal()（见其文档）。生产库当前规模（半年 49 个任务）下
   * 不清理是刻意选择：可预测 > 省几 KB。
   */
  enqueue(input: EnqueueInput): EnqueueOutcome;

  /**
   * 认领一个到期任务并授出有界租约。没有可认领任务时返回 undefined。
   * 可认领 = (queued 且 next_run_at <= now) 或 (leased 且 leased_until <= now)。
   * 后半句就是"死掉的 worker 的任务会被接管"——**不是**把它判失败。
   */
  claim(owner: string, leaseMs: number): Lease | undefined;

  /** 续租。leaseId 不匹配（已被接管/已取消/伪造）时返回 false，不抛。 */
  heartbeat(leaseId: string, extendMs: number): boolean;

  /**
   * 该 leaseId 此刻是否仍是这条任务的有效租约（状态 leased、未过期、未被接管）。
   * 供 queue/fenced-storage.ts 在**同一个事务里**校验写权 —— 这是业务写的
   * 数据库级 fencing，不是协作式检查（codex review round 2 的 P1）。
   */
  holdsLease(leaseId: string): boolean;

  /** 幂等提交成功结果。语义见 CommitResult。 */
  complete(leaseId: string): CommitResult;

  /** 提交失败：未到上限则按指数退避重投（写 next_run_at），到上限则进死信。 */
  fail(leaseId: string, error: string): FailureOutcome;

  /**
   * 取消。queued 或 leased 的任务都可取消；取消后永不再被认领，
   * 在途 worker 的租约立即作废（其后续 heartbeat/complete/fail 全部 stale）。
   * 任务不存在或已是终态时返回 false。
   */
  cancel(jobId: string): boolean;

  /**
   * 启动恢复：把**已过期**的租约交回可认领。返回恢复条数。
   * 这是替换旧 failInterrupted() 的那一步 —— 中断的任务回到队列，绝不判失败。
   * 有效期内的租约、以及一切终态条目都不受影响。
   */
  recoverExpiredLeases(): number;

  /**
   * 优雅停机：把本实例持有的租约立即交还（无需等到自然过期），返回交还条数。
   * 刻意**不**回退 attempts：投递次数是有界重试的依据，否则"每次都把进程搞崩"
   * 的毒药任务会无限重投。
   */
  releaseOwned(owner: string): number;

  get(jobId: string): QueueEntry | undefined;

  stats(): QueueStats;

  /**
   * 删除 updated_at 早于 before 的**终态**（done/failed/dead/cancelled）条目，
   * 返回删除条数。这是幂等键保留窗口的唯一释放手段。
   * 绝不触碰 queued/leased 条目。RM-3A 不自动调用它。
   */
  purgeTerminal(before: number): number;
}

/** RM-3B asynchronous form of the same queue contract. */
export interface AsyncQueueAdapter {
  enqueue(input: EnqueueInput): Promise<EnqueueOutcome>;
  claim(owner: string, leaseMs: number): Promise<Lease | undefined>;
  heartbeat(leaseId: string, extendMs: number): Promise<boolean>;
  holdsLease(leaseId: string): Promise<boolean>;
  complete(leaseId: string): Promise<CommitResult>;
  fail(leaseId: string, error: string): Promise<FailureOutcome>;
  cancel(jobId: string): Promise<boolean>;
  recoverExpiredLeases(): Promise<number>;
  releaseOwned(owner: string): Promise<number>;
  get(jobId: string): Promise<QueueEntry | undefined>;
  stats(): Promise<QueueStats>;
  purgeTerminal(before: number): Promise<number>;
}

export type QueueAdapterLike = QueueAdapter | AsyncQueueAdapter;
