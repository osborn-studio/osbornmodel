import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DcfFreshDataNotice } from "@/components/models/dcf/DcfFreshDataNotice";

describe("DCF fresh-data product state", () => {
  it("fresh：展示证据编号和可点击来源", () => {
    const html = renderToStaticMarkup(<DcfFreshDataNotice data={{
      entity: "宁德时代", asOf: "2026-08-02", query: "宁德时代 最新财报",
      attemptedAt: "2026-08-02T12:00:00.000Z", completedAt: "2026-08-02T12:00:01.000Z",
      provider: "brave-web", status: "fresh", degradationReason: null,
      provenanceId: "fd-1", facts: [{ field: "最新财报", value: "营收增长", source: { title: "公告", url: "https://example.com/a" } }],
    }} />);
    expect(html).toContain("最新资料已记录");
    expect(html).toContain("fd-1");
    expect(html).toContain('href="https://example.com/a"');
  });

  it("degraded：明确告知估值仍生成但必须人工复核", () => {
    const html = renderToStaticMarkup(<DcfFreshDataNotice data={{
      entity: "x", asOf: "2026-08-02", query: "x", attemptedAt: "2026-08-02", completedAt: "2026-08-02",
      provider: "unconfigured", status: "degraded", degradationReason: "SEARCH_NOT_CONFIGURED", provenanceId: "fd-2", facts: [],
    }} />);
    expect(html).toContain("最新资料服务已降级");
    expect(html).toContain("估值仍已生成");
    expect(html).toContain("人工复核");
  });
});
