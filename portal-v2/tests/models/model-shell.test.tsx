import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ModelShellView } from "@/components/shell/ModelShell";

describe("ModelShellView (pure presentational)", () => {
  it("renders title, currency, tier chip; slots when provided", () => {
    const html = renderToStaticMarkup(
      <ModelShellView title="现金流折现" currency="CNY" tier="pro" freshData={<div>FRESH</div>} historyRail={<div>HIST</div>}>
        <div>BODY</div>
      </ModelShellView>);
    expect(html).toContain("现金流折现");
    expect(html).toContain("CNY");
    expect(html).toContain("pro");
    expect(html).toContain("FRESH");
    expect(html).toContain("HIST");
    expect(html).toContain("BODY");
  });

  it("omits slots when null", () => {
    const html = renderToStaticMarkup(<ModelShellView title="x" currency="USD" tier="free"><div>B</div></ModelShellView>);
    expect(html).not.toContain("FRESH");
  });
});
