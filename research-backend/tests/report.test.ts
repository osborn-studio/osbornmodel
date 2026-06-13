import { describe, expect, it } from "vitest";
import type { Entity } from "../src/pipeline/entity";
import { assembleReport } from "../src/pipeline/report";

const entity: Entity = {
  canonicalName: "宁德时代新能源科技股份有限公司", listed: true, ticker: "300750.SZ",
  summary: "动力电池龙头", isManufacturing: true, ambiguous: true, note: "存在同名贸易公司，已选上市主体",
};

function sections() {
  return [
    { idx: 1, title: "所在行业", draftMd: "## 规模\n- **大**\n- 增长", citations: [{ title: "来源A", url: "https://a" }], degraded: false, verify: { status: "verified" as const, notes: "可靠" } },
    { idx: 2, title: "市场竞争格局与竞争对手", draftMd: "正文<script>alert(1)</script>", citations: [{ title: "来源A", url: "https://a" }, { title: "来源B", url: "https://b" }], degraded: false, verify: { status: "conflicting" as const, notes: "份额数据矛盾" } },
    { idx: 3, title: "业务模式、产品及特点", draftMd: "> ⚠ 检索失败，需人工补充", citations: [], degraded: true, verify: { status: "missing" as const, notes: "该章节未能获取" } },
  ];
}

describe("assembleReport", () => {
  const html = assembleReport({ entity, company: "宁德时代", notes: "关注产能", sections: sections(), generatedAt: "2026-06-12" });

  it("自包含 HTML + A4 打印样式", () => {
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("@page");
    expect(html).toContain("210mm");
  });
  it("封面含公司、日期、歧义说明与置信总评", () => {
    expect(html).toContain("宁德时代新能源科技股份有限公司");
    expect(html).toContain("2026-06-12");
    expect(html).toContain("已选上市主体");
    expect(html).toContain("1/3 段已校验");
  });
  it("渲染 markdown：标题/加粗/列表", () => {
    expect(html).toContain("<h4>规模</h4>");
    expect(html).toContain("<strong>大</strong>");
    expect(html).toContain("<li>增长</li>");
  });
  it("转义正文 HTML，防注入", () => {
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });
  it("校验徽标按状态渲染", () => {
    expect(html).toContain("已校验");
    expect(html).toContain("数据冲突");
    expect(html).toContain("缺失");
    expect(html).toContain("份额数据矛盾");
  });
  it("来源附录按 URL 去重", () => {
    expect(html.match(/https:\/\/a/g)!.length).toBe(1);
    expect(html).toContain("https://b");
  });

  it("不可信来源 URL（javascript:/data:）不渲染为可点击链接", () => {
    const out = assembleReport({
      entity, company: "X", notes: undefined, generatedAt: "2026-06-12",
      sections: [{
        idx: 1, title: "所在行业", draftMd: "正文", degraded: false,
        verify: { status: "verified" as const, notes: "ok" },
        citations: [
          { title: "恶意来源", url: "javascript:alert(document.cookie)" },
          { title: "正常来源", url: "https://good.example.com" },
        ],
      }],
    });
    // javascript: 不得出现在 href 中
    expect(out).not.toContain('href="javascript:');
    expect(out).not.toContain("href=\"javascript");
    // 合法 https 仍可点击
    expect(out).toContain('href="https://good.example.com"');
  });
});
