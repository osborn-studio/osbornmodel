// RM-1: fail-closed 启动守卫（与 abi-check.ts 同风格：可注入 log/exit，exit 78 = EX_CONFIG）。
// 任一子系统（config / sqlite / queue / corpus）初始化失败 → 一行 FATAL + exit(78)，
// launchd 不得带着坏掉的子系统对外服务。
import { describe, expect, it } from "vitest";
import { EX_CONFIG } from "../src/abi-check";
import { loadConfig } from "../src/config";
import { Db } from "../src/db";
import { initOrExit } from "../src/startup";

function capture() {
  const logs: string[] = [];
  const exits: number[] = [];
  return {
    logs,
    exits,
    opts: {
      log: (m: string) => logs.push(m),
      // 注入的 exit 不真正终止进程；initOrExit 必须自我防御（不 continue 执行调用者代码）。
      exit: ((code: number) => {
        exits.push(code);
        throw new Error(`__exit_${code}__`);
      }) as (code: number) => never,
    },
  };
}

describe("initOrExit（fail-closed 启动守卫）", () => {
  it("成功：返回 init 的值，不打日志、不退出", () => {
    const { logs, exits, opts } = capture();
    const v = initOrExit("config", () => 42, opts);
    expect(v).toBe(42);
    expect(logs).toEqual([]);
    expect(exits).toEqual([]);
  });

  it("失败：一行 FATAL（含子系统名 + 错误详情 + exit 78），exit(78)", () => {
    const { logs, exits, opts } = capture();
    expect(() =>
      initOrExit(
        "sqlite",
        () => {
          throw new Error("unable to open database file");
        },
        opts,
      ),
    ).toThrow("__exit_78__");
    expect(exits).toEqual([EX_CONFIG]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("[startup] FATAL");
    expect(logs[0]).toContain("sqlite");
    expect(logs[0]).toContain("unable to open database file");
    expect(logs[0]).toContain(`exit ${EX_CONFIG}`);
  });

  it("失败：非 Error 抛出也能字符串化进 FATAL 行", () => {
    const { logs, opts } = capture();
    expect(() =>
      initOrExit(
        "queue",
        () => {
          // eslint-disable-next-line no-throw-literal
          throw "boom";
        },
        opts,
      ),
    ).toThrow("__exit_78__");
    expect(logs[0]).toContain("boom");
    expect(logs[0]).toContain("queue");
  });

  it("集成：缺 BACKEND_API_KEY 的 loadConfig 经守卫 → exit(78) 而非裸异常", () => {
    const { logs, exits, opts } = capture();
    expect(() => initOrExit("config", () => loadConfig({}), opts)).toThrow("__exit_78__");
    expect(exits).toEqual([EX_CONFIG]);
    expect(logs[0]).toContain("BACKEND_API_KEY");
  });

  it("集成：SQLite 打不开（非法路径）经守卫 → exit(78)", () => {
    const { exits, opts } = capture();
    expect(() =>
      initOrExit("sqlite", () => new Db("/dev/null/definitely-not-a-dir/research.db"), opts),
    ).toThrow("__exit_78__");
    expect(exits).toEqual([EX_CONFIG]);
  });
});
