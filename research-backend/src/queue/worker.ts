// RM-3A：worker 池 —— 取代 src/queue.ts 那个进程内 FIFO。
//
// 它**只**负责调度：认领 → 执行 → 心跳续租 → 提交/失败 → 排水。
// 一切持久语义（租约、重试、死信、取消、幂等）都在 QueueAdapter 端口后面，
// 因此 RM-3B 换成 PostgreSQL 时本文件一行都不用改。
//
// 交付语义随端口：**at-least-once**。任务体可能被执行一次以上（进程被 kill -9
// 之后租约过期重投），所以 run() 必须是可重复执行的。
//
// ── 租约丢失时的 fencing（codex review round 1 的 P1）────────────────────────
// 队列侧的 fencing token 只能挡住"僵尸 worker 提交队列状态"，挡不住它**继续写业务数据**。
// 所以池子给每次执行配一个 AbortController：心跳发现租约已失（过期被接管 / 任务被取消）
// 或排水宽限用尽时立即 abort，run() 必须把这个 signal 一路传下去并在每个写点之前检查
// （见 pipeline/run.ts）。这是尽力而为的协作式取消：signal 触发到任务体真的停下之间
// 仍有一小段窗口，at-least-once 语义下这段窗口的重复写是被允许的（结果都是 upsert）。
import type { Lease, QueueAdapterLike } from "./port";
import type { MaybePromise } from "../maybe-promise";

export type RunResult = { status: "done" } | { status: "failed"; error: string };

export interface QueueWorkerPoolOptions {
  queue: QueueAdapterLike;
  /**
   * 执行任务体。抛异常等同于 { status: "failed" }。必须可重复执行。
   * signal 在租约丢失或排水宽限用尽时触发 —— 收到之后不得再写任何业务数据。
   */
  run: (lease: Lease, signal: AbortSignal) => Promise<RunResult>;
  /** 本实例标识：排水时按它交还自己持有的租约。 */
  owner: string;
  concurrency: number;
  /** 单次租约时长。进程被 kill -9 后，任务最多在这么久之后被别人接管。 */
  leaseMs?: number;
  /** 续租间隔。缺省 = leaseMs / 4（允许连续丢三次心跳仍不失租）。 */
  heartbeatMs?: number;
  /** 空转轮询间隔。入队方应当调用 notify() 立即唤醒，轮询只是兜底。 */
  pollMs?: number;
  onDone?: (lease: Lease) => MaybePromise<unknown>;
  /** 提交时发现租约已失效：本次执行的结果被丢弃，绝不当成成功或失败上报。 */
  onStale?: (lease: Lease) => MaybePromise<unknown>;
  onRetry?: (lease: Lease, nextRunAt: number, error: string) => MaybePromise<unknown>;
  onDeadLetter?: (lease: Lease, error: string) => MaybePromise<unknown>;
  onError?: (e: unknown, ctx: string) => void;
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class QueueWorkerPool {
  private readonly o: Required<Pick<QueueWorkerPoolOptions, "queue" | "run" | "owner" | "concurrency">> &
    QueueWorkerPoolOptions;
  private readonly leaseMs: number;
  private readonly heartbeatMs: number;
  private readonly pollMs: number;
  private readonly inFlight = new Map<string, { hb: NodeJS.Timeout; ac: AbortController }>();
  private timer: NodeJS.Timeout | null = null;
  private started = false;
  private draining = false;
  private drainPromise: Promise<void> | null = null;
  private pumping = false;
  private pumpRequested = false;

  constructor(opts: QueueWorkerPoolOptions) {
    this.o = opts;
    this.leaseMs = Math.max(1_000, opts.leaseMs ?? 60_000);
    // 心跳周期必须**明显短于**租约，否则一个完全健康的 worker 会例行丢租约
    // （codex review round 1 的 P2：原来只有下界，调用方传 heartbeatMs >= leaseMs 也照收）。
    // 上界取 leaseMs/2：至少还能丢一次心跳而不失租。
    this.heartbeatMs = Math.min(
      Math.max(50, opts.heartbeatMs ?? Math.floor(this.leaseMs / 4)),
      Math.floor(this.leaseMs / 2),
    );
    this.pollMs = Math.max(10, opts.pollMs ?? 500);
  }

  get inFlightCount(): number {
    return this.inFlight.size;
  }

  /** 夹紧之后真正生效的心跳周期（供配置断言用）。 */
  get effectiveHeartbeatMs(): number {
    return this.heartbeatMs;
  }

  start(): void {
    if (this.draining || this.started) return;
    this.started = true;
    void this.pump();
  }

  /** 入队之后立刻唤醒，省掉一个轮询周期的延迟。排水后为空操作。 */
  notify(): void {
    if (!this.started || this.draining) return;
    this.pumpRequested = true;
    void this.pump();
  }

  private schedule(): void {
    if (this.draining) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.pump();
    }, this.pollMs);
    this.timer.unref?.();
  }

  private async pump(): Promise<void> {
    if (!this.started || this.draining) return;
    if (this.pumping) {
      this.pumpRequested = true;
      return;
    }
    this.pumping = true;
    try {
      do {
        this.pumpRequested = false;
        while (this.inFlight.size < this.o.concurrency) {
          let lease: Lease | undefined;
          try {
            lease = await this.o.queue.claim(this.o.owner, this.leaseMs);
          } catch (e) {
            this.o.onError?.(e, "claim");
            break;
          }
          if (!lease) break;
          // PostgreSQL claim is asynchronous. A shutdown can begin while the
          // query is in flight, after drain() has already observed no local
          // work and released this owner's then-current leases. Re-check after
          // the await and return any just-acquired lease before dispatching it.
          if (this.draining) {
            try {
              await this.o.queue.releaseOwned(this.o.owner);
            } catch (e) {
              this.o.onError?.(e, "claim-during-drain");
            }
            break;
          }
          this.dispatch(lease);
        }
      } while (this.pumpRequested && !this.draining);
    } finally {
      this.pumping = false;
      this.schedule();
    }
  }

  private dispatch(lease: Lease): void {
    const ac = new AbortController();
    // 最后一次**证明**自己仍持有租约的时刻。心跳抛异常（例如写锁 SQLITE_BUSY）
    // 时它不会前进 —— 于是"心跳一直炸"与"心跳返回 false"殊途同归：
    // 只要一个完整租约周期内都没能证明持有租约，就必须自认失租并叫停任务体
    // （codex review round 2 的 P1：原来异常分支只记日志，租约到期被接管后
    //  旧 worker 还在跑，且它自己毫不知情）。
    let lastConfirmed = Date.now();
    const loseLease = (why: string): void => {
      clearInterval(hb);
      ac.abort();
      this.o.onError?.(new Error(`lease lost for ${lease.jobId}: ${why}`), "heartbeat");
    };
    let heartbeatRunning = false;
    const hb = setInterval(() => {
      if (heartbeatRunning || ac.signal.aborted) return;
      heartbeatRunning = true;
      void (async () => {
        try {
          if (await this.o.queue.heartbeat(lease.leaseId, this.leaseMs)) {
            lastConfirmed = Date.now();
            return;
          }
          // 租约已丢（过期被接管 / 任务被取消）。已经发出的网络副作用收不回来，
          // 但必须立刻叫停任务体，否则它会继续往业务表里写、把新 owner 的结果盖掉。
          loseLease("heartbeat rejected");
        } catch (e) {
          this.o.onError?.(e, "heartbeat");
          // 异常本身不等于失租（可能只是一次连接抖动）；但持续无法确认就等于失租。
          if (Date.now() - lastConfirmed >= this.leaseMs) loseLease("heartbeat unconfirmed for a full lease");
        } finally {
          heartbeatRunning = false;
        }
      })();
    }, this.heartbeatMs);
    hb.unref?.();
    this.inFlight.set(lease.jobId, { hb, ac });

    void this.o
      .run(lease, ac.signal)
      .catch((e): RunResult => ({ status: "failed", error: msg(e) }))
      .then((result) => this.settle(lease, result))
      .catch((e) => this.o.onError?.(e, "settle"))
      .finally(() => {
        const t = this.inFlight.get(lease.jobId);
        if (t) clearInterval(t.hb);
        this.inFlight.delete(lease.jobId);
        this.pumpRequested = true;
        void this.pump();
      });
  }

  private async settle(lease: Lease, result: RunResult): Promise<void> {
    // 提交结果必须被检查：租约在执行期间可能已经失效（被接管/被取消），
    // 那样这次执行的结论就作废了，绝不能当成成功或失败上报出去
    // （codex review round 1 的 P1：原来 complete() 的返回值被丢弃，
    //  一个已被取消的任务也会触发 onDone）。
    if (result.status === "done") {
      if ((await this.o.queue.complete(lease.leaseId)) === "stale-lease") {
        await this.o.onStale?.(lease);
        return;
      }
      await this.o.onDone?.(lease);
      return;
    }
    const outcome = await this.o.queue.fail(lease.leaseId, result.error);
    if (outcome.outcome === "retry") await this.o.onRetry?.(lease, outcome.nextRunAt, result.error);
    else if (outcome.outcome === "dead-letter") await this.o.onDeadLetter?.(lease, result.error);
    else await this.o.onStale?.(lease);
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
      // 宽限期用尽还没收尾的：先叫停任务体，再交还租约。顺序不能反 ——
      // 先交还租约、后叫停，等于放任一个濒死进程和新 owner 同时往业务表里写。
      for (const t of this.inFlight.values()) {
        clearInterval(t.hb);
        t.ac.abort();
      }
      this.inFlight.clear();
      try {
        // 只会命中仍处于 leased 且属于本实例的条目：已经跑完提交掉的不受影响。
        await this.o.queue.releaseOwned(this.o.owner);
      } catch (e) {
        this.o.onError?.(e, "drain");
      }
    })();
    return this.drainPromise;
  }
}
