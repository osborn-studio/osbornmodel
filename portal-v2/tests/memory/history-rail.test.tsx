import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { HistoryRail } from "@/components/memory/HistoryRail";

describe("HistoryRail", () => {
  it("有记录时渲染标题与日期", () => {
    const html = renderToStaticMarkup(
      <HistoryRail items={[{ id: "a", kind: "model_run", title: "贵州茅台 · dcf", created_at: "2026-07-01T00:00:00Z" }]} />
    );
    expect(html).toContain("贵州茅台 · dcf");
    expect(html).toContain("2026-07-01");
    expect(html).toContain("我的历史");
  });

  it("无记录时渲染 null", () => {
    const html = renderToStaticMarkup(<HistoryRail items={[]} />);
    expect(html).toBe("");
  });
});
