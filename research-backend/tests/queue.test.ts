import { describe, expect, it } from "vitest";
import { JobQueue } from "../src/queue";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("JobQueue", () => {
  it("FIFO 串行执行", async () => {
    const done: string[] = [];
    let release: (() => void) | null = null;
    const q = new JobQueue(async (id) => {
      if (id === "a") await new Promise<void>((r) => { release = r; });
      done.push(id);
    });
    q.enqueue("a");
    q.enqueue("b");
    await tick();
    expect(done).toEqual([]);      // a 还挂着，b 不得开跑
    release!();
    await tick(); await tick();
    expect(done).toEqual(["a", "b"]);
  });
  it("runner 抛错不阻塞后续任务", async () => {
    const done: string[] = [];
    const q = new JobQueue(async (id) => {
      if (id === "bad") throw new Error("x");
      done.push(id);
    });
    q.enqueue("bad");
    q.enqueue("ok");
    await tick(); await tick();
    expect(done).toEqual(["ok"]);
  });
});
