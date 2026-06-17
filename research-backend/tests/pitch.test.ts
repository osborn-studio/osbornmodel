import { describe, expect, it } from "vitest";
import { generateDeck, type Deck } from "../src/pitch";
import { MockLlm } from "../src/providers/mock";

const DECK_JSON = JSON.stringify({
  title: "示例项目",
  subtitle: "一句话定位",
  slides: [
    { title: "封面", bullets: ["项目名", "团队"], notes: "开场" },
    { title: "市场机会", bullets: ["千亿市场", "高增长"] },
  ],
});

describe("generateDeck", () => {
  it("根据资料生成 deck（解析 JSON）", async () => {
    const llm = new MockLlm([{ match: "项目资料", reply: DECK_JSON }]);
    const deck = await generateDeck(llm, { material: "我们做新能源项目" });
    expect(deck.title).toBe("示例项目");
    expect(deck.subtitle).toBe("一句话定位");
    expect(deck.slides).toHaveLength(2);
    expect(deck.slides[0].bullets).toContain("项目名");
    expect(deck.slides[0].notes).toBe("开场");
  });

  it("容忍前后缀文字与代码围栏", async () => {
    const llm = new MockLlm([{ match: "项目资料", reply: "好的，这是 deck：\n```json\n" + DECK_JSON + "\n```" }]);
    const deck = await generateDeck(llm, { material: "x" });
    expect(deck.slides).toHaveLength(2);
  });

  it("调整指令路径：把现有 deck 交给模型修改", async () => {
    const current: Deck = { title: "旧", subtitle: "旧副标题", slides: [{ title: "页", bullets: ["a"] }] };
    const ADJUSTED = JSON.stringify({
      title: "新标题",
      subtitle: "新副标题",
      slides: [{ title: "页", bullets: ["a", "新增要点"] }],
    });
    const llm = new MockLlm([{ match: "调整指令", reply: ADJUSTED }]);
    const deck = await generateDeck(llm, { material: "x", instruction: "增加一条要点", currentDeck: current });
    expect(deck.title).toBe("新标题");
    expect(deck.slides[0].bullets).toContain("新增要点");
    // 确认走的是修改分支：prompt 含「调整指令」与现有 deck 内容
    const sent = llm.calls[0].prompt;
    expect(sent).toContain("调整指令");
    expect(sent).toContain("旧副标题");
  });

  it("模型输出不可解析 → 抛错", async () => {
    const llm = new MockLlm([{ match: "项目资料", reply: "完全不是 JSON" }]);
    await expect(generateDeck(llm, { material: "x" })).rejects.toThrow();
  });
});
