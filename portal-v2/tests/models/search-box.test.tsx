import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SearchBox } from "@/components/search/SearchBox";
describe("SearchBox", () => {
  it("渲染输入框与按钮", () => {
    const html = renderToStaticMarkup(<SearchBox />);
    expect(html).toContain("查最新数据"); expect(html).toContain("搜索");
  });
  it("compact 收窄容器", () => {
    const html = renderToStaticMarkup(<SearchBox compact />);
    expect(html).toContain("280px");
  });
});
