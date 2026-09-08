import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelShellView } from "@/components/shell/ModelShell";

describe("ModelShellView (pure presentational)", () => {
  it("renders contextual title, currency and slots without duplicate account navigation", () => {
    const html = renderToStaticMarkup(
      <ModelShellView title="现金流折现" currency="CNY" tier="pro" freshData={<div>FRESH</div>} historyRail={<div>HIST</div>}>
        <div>BODY</div>
      </ModelShellView>);
    expect(html).toContain("现金流折现");
    expect(html).toContain("CNY");
    expect(html).not.toContain("套餐");
    expect(html).not.toContain("退出登录");
    expect(html).toContain("FRESH");
    expect(html).toContain("HIST");
    expect(html).toContain("BODY");
  });

  it("omits slots when null", () => {
    const html = renderToStaticMarkup(<ModelShellView title="x" currency="USD" tier="free"><div>B</div></ModelShellView>);
    expect(html).not.toContain("FRESH");
  });

  it("renders active-version chip next to the title when version provided", () => {
    const html = renderToStaticMarkup(
      <ModelShellView title="收购持有型" currency="CNY" tier="pro" version="0.9.0"><div>B</div></ModelShellView>);
    expect(html).toContain("计算版本 0.9.0");
  });

  it("omits version chip when version is undefined", () => {
    const html = renderToStaticMarkup(<ModelShellView title="x" currency="USD" tier="free"><div>B</div></ModelShellView>);
    expect(html).not.toContain("计算版本 0.9.0");
  });
});
