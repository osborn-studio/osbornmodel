import { after } from "next/server";
// 让工作在响应返回后继续执行。Edge/Serverless 会在 return 后冻结运行时，直接 void 的 promise 会被杀掉，
// 导致 fire-and-forget 的写入丢失（记忆写入实测就中招了）。after() 把回调排到响应之后执行。
// 单测里没有请求作用域，after() 会抛错 → 降级为普通 fire-and-forget（吞掉异常）。
export function afterResponse(fn: () => Promise<void>): void {
  try {
    after(fn);
  } catch {
    void fn().catch(() => {});
  }
}
