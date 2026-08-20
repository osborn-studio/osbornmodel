import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ValuationWorkbench from "@/components/valuation-workbench/ValuationWorkbench";

describe("ValuationWorkbench", () => {
  it("renders three method choices and the source-limit disclosure", () => {
    const html = renderToStaticMarkup(<ValuationWorkbench />);

    expect(html).toContain("长鑫 · 双带");
    expect(html).toContain("通用 · FCFF");
    expect(html).toContain("Nike China · SOTP");
    expect(html).toContain("来源限制");
  });
});
