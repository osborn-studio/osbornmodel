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

describe("JobQueue 并发", () => {
  it("concurrency=2 时两任务并行，第三个等待", async () => {
    const started: string[] = [];
    const releases: Record<string, () => void> = {};
    const q = new JobQueue(async (id) => { started.push(id); await new Promise<void>((r) => { releases[id] = r; }); }, 2);
    q.enqueue("a"); q.enqueue("b"); q.enqueue("c");
    await tick(); await tick();
    expect(started).toEqual(["a", "b"]); // c 等待
    releases["a"]();
    await tick(); await tick();
    expect(started).toEqual(["a", "b", "c"]); // a 完成后 c 启动
    releases["b"](); releases["c"]();
  });
  it("默认并发=1 时严格串行（兼容旧行为）", async () => {
    const started: string[] = [];
    const releases: Record<string, () => void> = {};
    const q = new JobQueue(async (id) => { started.push(id); await new Promise<void>((r) => { releases[id] = r; }); }, 1);
    q.enqueue("a"); q.enqueue("b");
    await tick(); await tick();
    expect(started).toEqual(["a"]);
    releases["a"](); await tick(); await tick();
    expect(started).toEqual(["a", "b"]); releases["b"]();
  });
});
