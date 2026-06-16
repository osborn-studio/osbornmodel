import { describe, expect, it } from "vitest";
import { assembleReport } from "../src/pipeline/report";

function sections() {
  return [
    { idx: 1, title: "所在行业", draftMd: "## 规模\n- **大**\n- 增长", citations: [{ title: "来源A", url: "https://a" }], degraded: false, verify: { status: "verified" as const, notes: "可靠" } },
    { idx: 2, title: "竞争", draftMd: "正文<script>alert(1)</script>", citations: [{ title: "来源A", url: "https://a" }, { title: "来源B", url: "https://b" }], degraded: false, verify: { status: "conflicting" as const, notes: "份额数据矛盾" } },
    { idx: 3, title: "业务", draftMd: "> ⚠ 检索失败", citations: [], degraded: true, verify: { status: "missing" as const, notes: "未获取" } },
  ];
}

describe("assembleReport", () => {
  const html = assembleReport({
    title: "宁德时代新能源科技股份有限公司",
    subtitle: "动力电池龙头 · 300750.SZ",
    notices: ["主体歧义：已选上市主体"],
    sections: sections(),
    generatedAt: "2026-06-12",
  });

  it("自包含 A4 HTML", () => {
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("@page");
    expect(html).toContain("210mm");
  });
  it("封面含 title/subtitle/notice/置信总评", () => {
    expect(html).toContain("宁德时代新能源科技股份有限公司");
    expect(html).toContain("动力电池龙头 · 300750.SZ");
    expect(html).toContain("2026-06-12");
    expect(html).toContain("已选上市主体");
    expect(html).toContain("1/3 段已校验");
  });
  it("渲染 markdown", () => {
    expect(html).toContain("<h4>规模</h4>");
    expect(html).toContain("<strong>大</strong>");
    expect(html).toContain("<li>增长</li>");
  });
  it("转义正文防注入", () => {
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });
  it("校验徽标", () => {
    expect(html).toContain("已校验");
    expect(html).toContain("数据冲突");
    expect(html).toContain("缺失");
  });
  it("来源附录去重", () => {
    expect(html.match(/https:\/\/a/g)!.length).toBe(1);
    expect(html).toContain("https://b");
  });
  it("不可信来源 URL 不渲染为链接", () => {
    const out = assembleReport({
      title: "X", subtitle: "", generatedAt: "2026-06-12",
      sections: [{ idx: 1, title: "T", draftMd: "正文", degraded: false, verify: { status: "verified" as const, notes: "" }, citations: [{ title: "恶意", url: "javascript:alert(1)" }, { title: "好", url: "https://good.example.com" }] }],
    });
    expect(out).not.toContain('href="javascript:');
    expect(out).toContain('href="https://good.example.com"');
  });
});
