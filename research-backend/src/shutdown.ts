// RM-2 Task 4（plan §8 Step 1）：SIGTERM 优雅停机。
// 契约：先停止接受新工作（onDraining：/ready 翻 503；server.close 停收新连接），
// 已建立连接收尾后 exit(0)；timeoutMs 内未收尾 → 强制 exit(1)。幂等（重复信号只走一次）。
//
// RM-3A 起 onDraining 允许返回 Promise：组合根在这里做**任务级排空**
// （QueueWorkerPool.drain —— 停止认领新任务，给在途任务一段宽限，然后把仍在手的
// 租约交还队列）。exit(0) 会同时等 server.close 与排空两件事，仍然被 timeoutMs 的
// 强杀定时器兜住，绝不无限悬挂。同步 onDraining 的旧行为逐字保持不变。
// 队列内进行中任务不再"允许失败"：它们回到可认领，下次启动继续（见 src/index.ts）。
// 依赖全部可注入（与 startup.ts / abi-check.ts 同风格），便于测试。

export interface CloseableServer {
  close(cb?: (err?: Error) => void): void;
}

export interface ShutdownOptions {
  server: CloseableServer;
  /**
   * 收到信号后第一件事：停止接受新工作（例如把 ready 标志翻 false）。
   * 返回 Promise 时，exit(0) 会等它 settle（成功或失败都算排空结束）。
   */
  onDraining?: () => void | Promise<void>;
  log?: (msg: string) => void;
  exit?: (code: number) => void;
  /** 强杀兜底时限，默认 10s（Render/docker stop 宽限期之内）。 */
  timeoutMs?: number;
}

export function createShutdownHandler(opts: ShutdownOptions): () => void {
  const log = opts.log ?? ((m: string) => console.error(m));
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  const timeoutMs = opts.timeoutMs ?? 10_000;
  let shuttingDown = false;

  return () => {
    if (shuttingDown) return; // 幂等：重复 SIGTERM 不再重复 close/exit
    shuttingDown = true;
    log(`[shutdown] SIGTERM received — draining: no new work accepted (grace ${timeoutMs}ms)`);
    const killer = setTimeout(() => {
      log(`[shutdown] grace period ${timeoutMs}ms elapsed with connections still open — forcing exit(1)`);
      exit(1);
    }, timeoutMs);

    let serverClosed = false;
    let workDrained = false;
    const finish = (): void => {
      if (!serverClosed || !workDrained) return;
      clearTimeout(killer);
      log("[shutdown] server closed cleanly — exit(0)");
      exit(0);
    };

    // 同步 onDraining（RM-2 旧形态）走这条路：workDrained 在 server.close 之前就为真，
    // 事件顺序与 RM-2 完全一致。异步 onDraining（RM-3A 任务级排空）则让 exit(0) 多等它一步。
    const draining = opts.onDraining?.();
    if (draining && typeof (draining as Promise<void>).then === "function") {
      const done = (): void => {
        workDrained = true;
        finish();
      };
      void (draining as Promise<void>).then(done, (e: unknown) => {
        log(`[shutdown] work drain failed (continuing): ${e instanceof Error ? e.message : String(e)}`);
        done();
      });
    } else {
      workDrained = true;
    }

    // Node http close：停收新连接，等在途请求收尾。keep-alive 空闲连接可能拖住 close，
    // 由上面的强杀定时器兜底 —— 停机绝不无限悬挂。
    opts.server.close(() => {
      serverClosed = true;
      finish();
    });
  };
}

/** 安装到真实进程信号上（index.ts 组合根调用）。 */
export function installGracefulShutdown(opts: ShutdownOptions, signals: NodeJS.Signals[] = ["SIGTERM", "SIGINT"]): void {
  const handler = createShutdownHandler(opts);
  for (const sig of signals) process.on(sig, handler);
}
