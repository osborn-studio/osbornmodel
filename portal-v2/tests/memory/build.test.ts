import { describe, expect, it } from "vitest";
import { buildMemoryItem } from "@/lib/memory/build";
describe("buildMemoryItem", () => {
  it("model_run: 公司+模型 → title/content/source_ref", () => {
    const m = buildMemoryItem("model_run", { model: "dcf", company: "贵州茅台", summary: "每股 2228", ref: "job-1" });
    expect(m.kind).toBe("model_run"); expect(m.title).toContain("贵州茅台"); expect(m.title).toContain("dcf");
    expect(m.content.text).toContain("2228"); expect(m.source_ref).toBe("job-1");
  });
  it("search: query → title/content", () => {
    const m = buildMemoryItem("search", { query: "宁德时代 年报", ref: "s-2" });
    expect(m.kind).toBe("search"); expect(m.title).toContain("宁德时代"); expect(m.content.text).toContain("宁德时代");
  });
  it("report: 标题截断 + 保留全文", () => {
    const long = "x".repeat(300);
    const m = buildMemoryItem("report", { model: "pitch", company: "A", summary: long, ref: "r-3" });
    expect(m.title.length).toBeLessThanOrEqual(120); expect(m.content.text).toBe(long);
  });
});
