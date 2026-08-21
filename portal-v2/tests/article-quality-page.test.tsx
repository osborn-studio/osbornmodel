import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ArticleQualityStudio from "@/components/article-quality/ArticleQualityStudio";

// Static-render contract: the studio ships its labels, inputs, and the
// eight dimension cards in server-renderable markup (no network/storage).
describe("article quality studio static render", () => {
  const html = renderToStaticMarkup(<ArticleQualityStudio />);

  it("renders title, category select with six profiles, body textarea, upload, sample and submit", () => {
    expect(html).toContain("文章标题");
    expect(html).toContain("领域画像");
    for (const label of ["finance", "biopharma", "technology", "socio-political", "linguistics", "mindset"]) {
      expect(html).toContain(`value="${label}"`);
    }
    expect(html).toContain("正文内容");
    expect(html).toContain('type="file"');
    expect(html).toContain(".md/.txt");
    expect(html).toContain("载入示例");
    expect(html).toContain("开始分析");
  });

  it("renders character count and a zero-network privacy note", () => {
    expect(html).toContain("0 字");
    expect(html).toContain("本地计算");
  });

  it("keeps the initial result in a waiting state instead of claiming a perfect score", () => {
    expect(html).toContain("等待分析");
    expect(html).not.toContain("八个维度全部满分");
  });

  it("renders the eight dimension cards with score/max columns before analysis", () => {
    const dimensionNames = ["深度", "数据指标", "领域术语", "引用溯源", "章节结构", "列表结构", "结论标记", "研究价值"];
    for (const name of dimensionNames) expect(html).toContain(name);
    expect(html).toContain("/110");
    // 8 cards × one "/max" affordance each (score column header uses "/30" style maxima)
    expect((html.match(/\/\d+"/g) ?? []).length).toBeGreaterThanOrEqual(8);
  });

  it("uses form labels tied to inputs for accessibility", () => {
    expect(html).toContain('for="aq-title"');
    expect(html).toContain('id="aq-title"');
    expect(html).toContain('for="aq-body"');
    expect(html).toContain('id="aq-body"');
    expect(html).toContain('id="aq-title" required=""');
    expect(html).toContain('id="aq-body" required=""');
  });
});
