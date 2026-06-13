import { describe, expect, it } from "vitest";
import { MockLlm, MockSearch } from "../src/providers/mock";

describe("MockLlm", () => {
  it("按子串规则路由回复", async () => {
    const llm = new MockLlm([{ match: "实体", reply: '{"a":1}' }], "fallback");
    expect(await llm.generate({ prompt: "请确认实体 X" })).toBe('{"a":1}');
    expect(await llm.generate({ prompt: "别的" })).toBe("fallback");
  });
  it("fail 规则抛错", async () => {
    const llm = new MockLlm([{ match: "炸", reply: "", fail: true }]);
    await expect(llm.generate({ prompt: "炸一下" })).rejects.toThrow(/mock 故障/);
  });
  it("generateWithSearch 返回 citations", async () => {
    const llm = new MockLlm([], "正文");
    const r = await llm.generateWithSearch({ prompt: "x" });
    expect(r.text).toBe("正文");
    expect(r.citations[0].url).toContain("http");
  });
  it("system 也参与匹配", async () => {
    const llm = new MockLlm([{ match: "复核员", reply: "ok" }]);
    expect(await llm.generate({ system: "你是复核员", prompt: "x" })).toBe("ok");
  });
});

describe("MockSearch", () => {
  it("返回固定结果", async () => {
    const s = new MockSearch([{ title: "t", url: "u", snippet: "s" }]);
    expect(await s.search("任意")).toEqual([{ title: "t", url: "u", snippet: "s" }]);
  });
});

describe("MockLlm 阶段默认（router 纯默认 mock）", () => {
  it("无规则且默认 fallback 时，各阶段返回契约合法默认", async () => {
    const llm = new MockLlm();
    const entity = await llm.generate({ prompt: "请确认公司主体「测试」" });
    expect(JSON.parse(entity).canonicalName).toContain("Mock");
    const draft = await llm.generate({ prompt: "请基于参考资料撰写本章节" });
    expect(draft).toContain("##");
    const verify = await llm.generate({ prompt: "请复核该章节关键事实" });
    expect(JSON.parse(verify).status).toBe("verified");
  });
  it("一旦自定义 fallback，则不启用阶段默认（保留失败语义）", async () => {
    const llm = new MockLlm([], "完全不是 JSON");
    expect(await llm.generate({ prompt: "请确认公司主体「测试」" })).toBe("完全不是 JSON");
  });
});
