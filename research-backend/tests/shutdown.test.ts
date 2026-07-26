// RM-2 Task 4（plan §8 Step 1）：SIGTERM 优雅停机契约。
// 语义：收到 SIGTERM → 先停止接受新工作（onDraining：/ready 翻 503 + server.close
// 停收新连接），已建立连接自然收尾后 exit(0)；超时未收尾 → 强制 exit(1)。
// 队列内进行中任务按现行契约允许失败：进程退出后由下次启动的 failInterrupted()
// 判失败（见 src/index.ts），本契约不承诺任务级排空。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShutdownHandler } from "../src/shutdown";

interface FakeServer {
  close(cb?: (err?: Error) => void): void;
}

function harness(opts: { autoClose?: boolean } = {}) {
  const events: string[] = [];
  let closeCb: ((err?: Error) => void) | undefined;
  const server: FakeServer = {
    close(cb) {
      events.push("server.close");
      closeCb = cb;
      if (opts.autoClose !== false) cb?.();
    },
  };
  const exits: number[] = [];
  const handler = createShutdownHandler({
    server,
    onDraining: () => events.push("draining"),
    log: () => {},
    exit: (code: number) => {
      events.push(`exit(${code})`);
      exits.push(code);
    },
    timeoutMs: 10_000,
  });
  return { events, exits, handler, finishClose: () => closeCb?.() };
}

describe("createShutdownHandler", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("先 draining（停收新工作），再 server.close，收尾后 exit(0)", () => {
    const h = harness();
    h.handler();
    expect(h.events).toEqual(["draining", "server.close", "exit(0)"]);
  });

  it("close 一直不收尾 → timeoutMs 后强制 exit(1)", () => {
    const h = harness({ autoClose: false });
    h.handler();
    expect(h.exits).toEqual([]);
    vi.advanceTimersByTime(9_999);
    expect(h.exits).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(h.exits).toEqual([1]);
  });

  it("重复触发幂等：第二次 SIGTERM 不再重复 close/exit", () => {
    const h = harness({ autoClose: false });
    h.handler();
    h.handler();
    expect(h.events.filter((e) => e === "server.close")).toHaveLength(1);
    h.finishClose();
    expect(h.exits).toEqual([0]);
  });

  it("close 正常收尾后取消强杀定时器（不再补一枪 exit(1)）", () => {
    const h = harness({ autoClose: false });
    h.handler();
    h.finishClose();
    vi.advanceTimersByTime(60_000);
    expect(h.exits).toEqual([0]);
  });
});
