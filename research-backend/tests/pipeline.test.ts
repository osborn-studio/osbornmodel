import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { runJob } from "../src/pipeline/run";
import { MockLlm } from "../src/providers/mock";

const ENTITY_JSON = JSON.stringify({
  canonicalName: "A股份有限公司", listed: true, summary: "测试公司", isManufacturing: false, ambiguous: false,
});

function happyLlm() {
  return new MockLlm([
    { match: "确认公司主体", reply: ENTITY_JSON },
    { match: "撰写本章节", reply: "## 小节\n- 要点一" },
  ]);
}
function happyVerifier() {
  return new MockLlm([{ match: "复核", reply: '{"status":"verified","notes":"可靠"}' }]);
}

describe("runJob", () => {
  it("happy path：7 段完成 → done + 报告落库", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("A公司");
    await runJob(job.id, { db, primary: happyLlm(), verifier: happyVerifier(), search: undefined, jobTimeoutMs: 60_000 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    expect(got.progress).toBe(7);
    expect(db.listSections(job.id)).toHaveLength(7);
    const html = db.getReport(job.id)!;
    expect(html).toContain("A股份有限公司");
    expect(html).toContain("7/7 段已校验");
  });

  it("单段两次失败 → 该段降级，整单仍 done", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("A公司");
    const primary = new MockLlm([
      { match: "确认公司主体", reply: ENTITY_JSON },
      { match: "主要客户", reply: "", fail: true },
      { match: "撰写本章节", reply: "正文" },
    ]);
    await runJob(job.id, { db, primary, verifier: happyVerifier(), search: undefined, jobTimeoutMs: 60_000 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    const s4 = db.listSections(job.id).find((s) => s.idx === 4)!;
    expect(s4.draft_md).toContain("需人工补充");
    expect(s4.verify_status).toBe("missing");
  });

  it("实体确认失败 → 整单 failed", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("A公司");
    const primary = new MockLlm([{ match: "确认公司主体", reply: "不是JSON" }]);
    await runJob(job.id, { db, primary, verifier: happyVerifier(), search: undefined, jobTimeoutMs: 60_000 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("failed");
    expect(got.error).toContain("实体确认失败");
  });

  it("超时 → 剩余段降级为缺失，报告仍生成", async () => {
    const db = new Db(":memory:");
    const job = db.createJob("A公司");
    await runJob(job.id, { db, primary: happyLlm(), verifier: happyVerifier(), search: undefined, jobTimeoutMs: -1 });
    const got = db.getJob(job.id)!;
    expect(got.status).toBe("done");
    for (const s of db.listSections(job.id)) {
      expect(s.draft_md).toContain("超时");
      expect(s.verify_status).toBe("missing");
    }
  });
});
