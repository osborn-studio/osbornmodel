// RM-3A / codex review round 1 的 P1：租约丢失后 runJob 必须停止写业务数据。
//
// 光在队列侧做 fencing 是不够的：僵尸 worker 的 runJob 仍在跑，
// 它会继续 updateJob / saveSection / saveReport，把新 owner 写的结果盖掉。
// 所以 abort 必须一路传进流水线，并在**每一个写点之前**被检查。
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { runJob } from "../src/pipeline/run";
import { MockLlm } from "../src/providers/mock";

const ENTITY_JSON = JSON.stringify({
  canonicalName: "Abort 测试公司", listed: false, summary: "s", isManufacturing: false, ambiguous: false,
});

function deps(db: Db, abort?: AbortSignal) {
  return {
    db,
    primary: new MockLlm([
      { match: "确认公司主体", reply: ENTITY_JSON },
      { match: "撰写本章节", reply: "## 章节\n正文" },
    ]),
    verifier: new MockLlm([{ match: "复核", reply: JSON.stringify({ status: "verified", notes: "ok" }) }]),
    search: undefined,
    jobTimeoutMs: 30_000,
    abort,
  };
}

describe("runJob：abort 之后不再写任何业务数据", () => {
  it("一开始就 abort → jobs 行保持 queued，不落 section / report", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("Abort 测试公司");
    const ac = new AbortController();
    ac.abort();

    await runJob(job.id, deps(db, ac.signal));

    const after = db.getJob(job.id)!;
    expect(after.status).toBe("queued");     // 连 running 都没写
    expect(after.error).toBeNull();
    expect(db.listSections(job.id)).toEqual([]);
    expect(db.getReport(job.id)).toBeUndefined();
  });

  it("不 abort 时行为完全不变（abort 支持不得改变正常路径）", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("Abort 测试公司");
    await runJob(job.id, deps(db));
    expect(db.getJob(job.id)!.status).toBe("done");
    expect(db.listSections(job.id).length).toBeGreaterThan(0);
    expect(db.getReport(job.id)).toBeTruthy();
  });

  it("跑到一半 abort → 不写终态，也不把任务判失败（让队列去决定重投）", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("Abort 测试公司");
    const ac = new AbortController();
    // 第一次调用 LLM（实体确认）返回之后就 abort：此刻流水线刚要进入起草循环。
    // 流水线优先走 generateWithSearch（anthropic 原生检索），退化时才用 generate，
    // 两个都要挂钩，否则 abort 根本不会被触发、测试会因为错误的理由变绿。
    let calls = 0;
    const d = deps(db, ac.signal);
    const gen = d.primary.generate.bind(d.primary);
    const genSearch = d.primary.generateWithSearch.bind(d.primary);
    const trip = <T>(r: T): T => {
      if (++calls === 1) ac.abort();
      return r;
    };
    d.primary.generate = async (req) => trip(await gen(req));
    d.primary.generateWithSearch = async (req) => trip(await genSearch(req));
    expect(calls).toBe(0);

    await runJob(job.id, d);

    expect(calls, "必须真的调用过模型（否则 abort 没被触发，测试等于没测）").toBeGreaterThan(0);
    expect(ac.signal.aborted).toBe(true);
    const after = db.getJob(job.id)!;
    expect(after.status).not.toBe("done");
    expect(after.status).not.toBe("failed");
    expect(db.getReport(job.id)).toBeUndefined();
  });
});
