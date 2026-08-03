// RM-1: fail-closed 启动守卫（与 abi-check.ts 同风格）。
// 任一子系统（config / sqlite / queue / corpus…）初始化抛错 →
// 一行可读 FATAL 日志 + exit(78)（EX_CONFIG），绝不半初始化对外服务。
// 依赖全部可注入，便于测试且不真正杀掉测试进程。
import { EX_CONFIG } from "./abi-check";

export interface InitGuardOptions {
  exit?: (code: number) => never;
  log?: (msg: string) => void;
}

/**
 * 运行 init()；成功返回其值，抛错则打一行
 * `[startup] FATAL <subsystem> init failed: <detail> (exit 78)` 并 exit(78)。
 */
export function initOrExit<T>(subsystem: string, init: () => T, opts: InitGuardOptions = {}): T {
  const log = opts.log ?? ((m: string) => console.error(m));
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  try {
    return init();
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    log(`[startup] FATAL ${subsystem} init failed: ${detail} (exit ${EX_CONFIG})`);
    exit(EX_CONFIG);
    // 注入的 exit 可能不真正终止；防御性抛出，绝不让调用者拿到 undefined 继续跑。
    throw new Error(`startup: ${subsystem} init failed and exit(${EX_CONFIG}) did not terminate`);
  }
}

/** Async twin used by RM-3B network-backed initialization. */
export async function initOrExitAsync<T>(
  subsystem: string,
  init: () => Promise<T>,
  opts: InitGuardOptions = {},
): Promise<T> {
  const log = opts.log ?? ((m: string) => console.error(m));
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  try {
    return await init();
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    log(`[startup] FATAL ${subsystem} init failed: ${detail} (exit ${EX_CONFIG})`);
    exit(EX_CONFIG);
    throw new Error(`startup: ${subsystem} init failed and exit(${EX_CONFIG}) did not terminate`);
  }
}
