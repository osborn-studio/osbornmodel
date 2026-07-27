// RM-3A：worker 池 —— 取代 src/queue.ts 那个进程内 FIFO。
//
// 它**只**负责调度：认领 → 执行 → 心跳续租 → 提交/失败 → 排水。
// 一切持久语义（租约、重试、死信、取消、幂等）都在 QueueAdapter 端口后面，
// 因此 RM-3B 换成 PostgreSQL 时本文件一行都不用改。
//
// 交付语义随端口：**at-least-once**。任务体可能被执行一次以上（进程被 kill -9
// 之后租约过期重投），所以 run() 必须是可重复执行的。
import type { Lease, QueueAdapter } from "./port";

export type RunResult = { status: "done" } | { status: "failed"; error: string };

export interface QueueWorkerPoolOptions {
  queue: QueueAdapter;
  /** 执行任务体。抛异常等同于 { status: "failed" }。必须可重复执行。 */
  run: (lease: Lease) => Promise<RunResult>;
  /** 本实例标识：排水时按它交还自己持有的租约。 */
  owner: string;
  concurrency: number;
  /** 单次租约时长。进程被 kill -9 后，任务最多在这么久之后被别人接管。 */
  leaseMs?: number;
  /** 续租间隔。缺省 = leaseMs / 4（允许连续丢三次心跳仍不失租）。 */
  heartbeatMs?: number;
  /** 空转轮询间隔。入队方应当调用 notify() 立即唤醒，轮询只是兜底。 */
  pollMs?: number;
  onDone?: (lease: Lease) => void;
  onRetry?: (lease: Lease, nextRunAt: number, error: string) => void;
  onDeadLetter?: (lease: Lease, error: string) => void;
  onError?: (e: unknown, ctx: string) => void;
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class QueueWorkerPool {
  private readonly o: Required<Pick<QueueWorkerPoolOptions, "queue" | "run" | "owner" | "concurrency">> &
    QueueWorkerPoolOptions;
  private readonly leaseMs: number;
  private readonly heartbeatMs: number;
  private readonly pollMs: number;
  private readonly inFlight = new Map<string, NodeJS.Timeout>();
  private timer: NodeJS.Timeout | null = null;
  private started = false;
  private draining = false;
  private drainPromise: Promise<void> | null = null;

  constructor(opts: QueueWorkerPoolOptions) {
    this.o = opts;
    this.leaseMs = Math.max(1_000, opts.leaseMs ?? 60_000);
    this.heartbeatMs = Math.max(50, opts.heartbeatMs ?? Math.floor(this.leaseMs / 4));
    this.pollMs = Math.max(10, opts.pollMs ?? 500);
  }

  get inFlightCount(): number {
    return this.inFlight.size;
  }

  start(): void {
    if (this.draining || this.started) return;
    this.started = true;
    this.pump();
  }

  /** 入队之后立刻唤醒，省掉一个轮询周期的延迟。排水后为空操作。 */
  notify(): void {
    if (!this.started || this.draining) return;
    this.pump();
  }

  private schedule(): void {
    if (this.draining) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pump();
    }, this.pollMs);
    this.timer.unref?.();
  }

  private pump(): void {
    if (!this.started || this.draining) return;
    while (this.inFlight.size < this.o.concurrency) {
      let lease: Lease | undefined;
      try {
        lease = this.o.queue.claim(this.o.owner, this.leaseMs);
      } catch (e) {
        this.o.onError?.(e, "claim");
        break;
      }
      if (!lease) break;
      this.dispatch(lease);
    }
    this.schedule();
  }

  private dispatch(lease: Lease): void {
    const hb = setInterval(() => {
      try {
        if (!this.o.queue.heartbeat(lease.leaseId, this.leaseMs)) {
          // 租约已丢（过期被接管 / 任务被取消）。无法中断已经发出的副作用，
          // 但停止续租，并让后续提交按 stale 处理 —— at-least-once 的正常一幕。
          clearInterval(hb);
          this.o.onError?.(new Error(`lease lost for ${lease.jobId}`), "heartbeat");
        }
      } catch (e) {
        this.o.onError?.(e, "heartbeat");
      }
    }, this.heartbeatMs);
    hb.unref?.();
    this.inFlight.set(lease.jobId, hb);

    void this.o
      .run(lease)
      .catch((e): RunResult => ({ status: "failed", error: msg(e) }))
      .then((result) => this.settle(lease, result))
      .catch((e) => this.o.onError?.(e, "settle"))
      .finally(() => {
        const t = this.inFlight.get(lease.jobId);
        if (t) clearInterval(t);
        this.inFlight.delete(lease.jobId);
        this.pump();
      });
  }

  private settle(lease: Lease, result: RunResult): void {
    if (result.status === "done") {
      this.o.queue.complete(lease.leaseId);
      this.o.onDone?.(lease);
      return;
    }
    const outcome = this.o.queue.fail(lease.leaseId, result.error);
    if (outcome.outcome === "retry") this.o.onRetry?.(lease, outcome.nextRunAt, result.error);
    else if (outcome.outcome === "dead-letter") this.o.onDeadLetter?.(lease, result.error);
  }

  /**
   * 优雅排水：立刻停止认领新任务，给在途任务 graceMs 收尾，
   * 然后把仍然在手的租约交还队列（回到可认领，**不判失败**）。
   * 幂等：重复调用返回同一个 promise。
   */
  drain(graceMs = 5_000): Promise<void> {
    if (this.drainPromise) return this.drainPromise;
    this.draining = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.drainPromise = (async () => {
      const deadline = Date.now() + graceMs;
      while (this.inFlight.size > 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 20));
      }
      for (const t of this.inFlight.values()) clearInterval(t);
      this.inFlight.clear();
      try {
        // 只会命中仍处于 leased 且属于本实例的条目：已经跑完提交掉的不受影响。
        this.o.queue.releaseOwned(this.o.owner);
      } catch (e) {
        this.o.onError?.(e, "drain");
      }
    })();
    return this.drainPromise;
  }
}
