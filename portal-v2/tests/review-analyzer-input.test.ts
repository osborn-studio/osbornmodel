import { describe, expect, it } from "vitest";
import { parseReviewCsv, parseReviewText } from "@/lib/review-analyzer/input";

describe("review analyzer input parsing", () => {
  it("parses rating-prefixed pasted lines and plain review lines", () => {
    expect(parseReviewText("5 | 续航很棒\n2\t包装破损\n普通评论内容")).toEqual([
      { text: "续航很棒", rating: 5 },
      { text: "包装破损", rating: 2 },
      { text: "普通评论内容" },
    ]);
  });

  it("parses quoted CSV including commas and common Chinese headers", () => {
    const csv = '评价正文,评分,日期\n"续航很好, 很轻",5,2026-08-01\n包装破损,2,2026-08-02';
    expect(parseReviewCsv(csv)).toEqual([
      { text: "续航很好, 很轻", rating: 5, date: "2026-08-01" },
      { text: "包装破损", rating: 2, date: "2026-08-02" },
    ]);
  });

  it("rejects CSV without a review-content column", () => {
    expect(() => parseReviewCsv("name,score\nA,5")).toThrow("评论内容列");
  });

  it("rejects a non-empty rating outside the supported 1-5 range", () => {
    expect(() => parseReviewCsv("review,rating\n很好用,6\n包装不错,4")).toThrow("评分必须在 1-5 之间");
  });
});
