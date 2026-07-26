// RM-2 Task 4（plan §8 Step 1）：SIGTERM 优雅停机。
// 契约：先停止接受新工作（onDraining：/ready 翻 503；server.close 停收新连接），
// 已建立连接收尾后 exit(0)；timeoutMs 内未收尾 → 强制 exit(1)。幂等（重复信号只走一次）。
// 明确记录：队列内进行中任务允许失败 —— 进程退出后由下次启动的 failInterrupted()
// 判失败（现行 RM-1 契约，见 index.ts），本模块不做任务级排空。
// 依赖全部可注入（与 startup.ts / abi-check.ts 同风格），便于测试。

export interface CloseableServer {
  close(cb?: (err?: Error) => void): void;
}

export interface ShutdownOptions {
  server: CloseableServer;
  /** 收到信号后第一件事：停止接受新工作（例如把 ready 标志翻 false）。 */
  onDraining?: () => void;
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
    opts.onDraining?.();
    const killer = setTimeout(() => {
      log(`[shutdown] grace period ${timeoutMs}ms elapsed with connections still open — forcing exit(1)`);
      exit(1);
    }, timeoutMs);
    // Node http close：停收新连接，等在途请求收尾。keep-alive 空闲连接可能拖住 close，
    // 由上面的强杀定时器兜底 —— 停机绝不无限悬挂。
    opts.server.close(() => {
      clearTimeout(killer);
      log("[shutdown] server closed cleanly — exit(0)");
      exit(0);
    });
  };
}

/** 安装到真实进程信号上（index.ts 组合根调用）。 */
export function installGracefulShutdown(opts: ShutdownOptions, signals: NodeJS.Signals[] = ["SIGTERM", "SIGINT"]): void {
  const handler = createShutdownHandler(opts);
  for (const sig of signals) process.on(sig, handler);
}
