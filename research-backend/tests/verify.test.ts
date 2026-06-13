import { describe, expect, it } from "vitest";
import type { Entity } from "../src/pipeline/entity";
import type { SectionDraft } from "../src/pipeline/research";
import { normalizeVerify, verifySection } from "../src/pipeline/verify";
import { MockLlm } from "../src/providers/mock";

const entity: Entity = { canonicalName: "A公司", listed: false, summary: "测试", isManufacturing: false, ambiguous: false };
const draft: SectionDraft = { idx: 1, title: "所在行业", draftMd: "草稿内容", citations: [], degraded: false };

describe("verifySection", () => {
  it("解析校验 JSON", async () => {
    const verifier = new MockLlm([{ match: "复核", reply: '{"status":"conflicting","notes":"规模数据互相矛盾"}' }]);
    const v = await verifySection(draft, entity, verifier);
    expect(v).toEqual({ status: "conflicting", notes: "规模数据互相矛盾" });
  });
  it("输出无法解析时归为 low-confidence", async () => {
    const verifier = new MockLlm([], "我觉得还行");
    const v = await verifySection(draft, entity, verifier);
    expect(v.status).toBe("low-confidence");
  });
});

describe("normalizeVerify", () => {
  it("非法 status 归为 low-confidence", () => {
    expect(normalizeVerify({ status: "great", notes: "x" }).status).toBe("low-confidence");
    expect(normalizeVerify(null).status).toBe("low-confidence");
  });
  it("合法值透传", () => {
    expect(normalizeVerify({ status: "verified", notes: "ok" })).toEqual({ status: "verified", notes: "ok" });
  });
});
