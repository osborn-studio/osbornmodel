// WP-13 shared playground component tests. Environment is "node" (no jsdom),
// so interaction behavior is covered by (a) rendering accessible markup with
// renderToStaticMarkup and asserting ARIA wiring, and (b) unit-testing the
// pure keyboard-rotation helper used by the keydown handler.

import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AuditTabs } from "@/components/playground/AuditTabs";
import { CheckPanel } from "@/components/playground/CheckPanel";
import { EvidenceTable } from "@/components/playground/EvidenceTable";
import { PlaygroundShell } from "@/components/playground/PlaygroundShell";
import { nextSelectedIndex } from "@/components/playground/shared";
import type { AuditCheck, EvidenceRecord } from "@/lib/playground/types";

const VERSION = {
  skillVersion: "0.1.0",
  engineVersion: "1.0.0",
  inputSchemaVersion: "1.0.0",
  outputSchemaVersion: "1.0.0",
  sourceModelVersion: "CXMT V7.4",
  releaseDigest: "sha256:" + "a".repeat(64),
};

function render(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

describe("PlaygroundShell", () => {
  it("exposes name, skill identity, version tuple and run status in the header", () => {
    const html = render(
      <PlaygroundShell title="长鑫双区间估值" skillId="equity.cxmt-double-band" version={VERSION} runStatus="blocked">
        内容
      </PlaygroundShell>,
    );
    expect(html).toContain("长鑫双区间估值");
    expect(html).toContain("equity.cxmt-double-band");
    expect(html).toContain("0.1.0");
    expect(html).toContain("1.0.0");
    expect(html).toContain("CXMT V7.4");
    expect(html).toContain("已阻断");
    expect(html).toContain("role=\"status\"");
  });

  it("keeps versions, disclaimer and content in an lg two-column narrow-safe layout", () => {
    const html = render(
      <PlaygroundShell title="通用 DCF" skillId="equity.valuation-model-core" version={VERSION} sidePanel={<p>警告区</p>}>
        <p>主区</p>
      </PlaygroundShell>,
    );
    expect(html).toContain("lg:grid-cols-[1fr_320px]");
    expect(html).toContain("警告区");
    expect(html).toContain("主区");
    expect(html).toContain("不构成投资建议");
  });
});

describe("AuditTabs keyboard-accessible tabs", () => {
  function tabs() {
    return (
      <AuditTabs label="审计视图" tabs={[
        { id: "summary", label: "摘要", content: <p>摘要内容</p> },
        { id: "checks", label: "校验", content: <p>校验内容</p> },
        { id: "sources", label: "来源", content: <p>来源内容</p> },
      ]} />
    );
  }

  it("renders the ARIA tabs pattern with named tablist and labelled panels", () => {
    const html = render(tabs());
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="审计视图"');
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"/);
    expect((html.match(/aria-selected="false"/g) ?? []).length).toBe(2);
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('aria-labelledby');
    expect(html).toMatch(/aria-controls="[^"]*panel-summary"/);
  });

  it("uses a roving tabindex: only the active tab is tabbable", () => {
    const html = render(tabs());
    const tabStops = Array.from(html.matchAll(/role="tab"[^>]*tabindex="(-?\d+)"/g)).map((m) => m[1]);
    expect(tabStops).toEqual(["0", "-1", "-1"]);
  });

  it("shows the first panel only", () => {
    const html = render(tabs());
    expect(html).toContain("摘要内容");
    expect(html).not.toContain("校验内容");
    expect(html).not.toContain("来源内容");
  });

  it("rotates focus per the ARIA pattern (pure helper used by onKeyDown)", () => {
    expect(nextSelectedIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextSelectedIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextSelectedIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextSelectedIndex("ArrowDown", 1, 3)).toBe(2);
    expect(nextSelectedIndex("ArrowUp", 1, 3)).toBe(0);
    expect(nextSelectedIndex("Home", 2, 3)).toBe(0);
    expect(nextSelectedIndex("End", 0, 3)).toBe(2);
    expect(nextSelectedIndex("Enter", 1, 3)).toBeNull();
    expect(nextSelectedIndex("ArrowRight", 0, 0)).toBeNull();
  });
});

describe("EvidenceTable", () => {
  const evidence: EvidenceRecord[] = [
    {
      id: "ev-1", claim: "存储行业周期收入", value: 128.4, unit: "亿元", period: "FY2026",
      entityScope: "cxmt", epistemicStatus: "assumption", sourceId: "cxmt-v74",
      confidence: "medium",
    },
    {
      id: "ev-2", claim: "已发行股份", value: "37.3 亿股", entityScope: "cxmt",
      epistemicStatus: "fact", sourceId: "cxmt-v74", confidence: "high",
    },
  ];

  it("renders claims with text (not color-only) epistemic status and confidence", () => {
    const html = render(<EvidenceTable evidence={evidence} />);
    expect(html).toContain("存储行业周期收入");
    expect(html).toContain("128.4 亿元");
    expect(html).toContain("假设");
    expect(html).toContain("事实");
    expect(html).toContain("中");
    expect(html).toContain("高");
    expect(html).toContain("cxmt-v74");
  });

  it("wraps the table for narrow screens and keeps a screen-reader caption", () => {
    const html = render(<EvidenceTable evidence={evidence} />);
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("min-w-[720px]");
    expect(html).toContain("<caption");
    expect(html).toContain('scope="col"');
  });

  it("renders an explicit empty state", () => {
    const html = render(<EvidenceTable evidence={[]} emptyText="尚无证据。" />);
    expect(html).toContain("尚无证据。");
    expect(html).not.toContain("<table");
  });
});

describe("CheckPanel", () => {
  const checks: AuditCheck[] = [
    { id: "run.wacc_gt_g", scope: "run", severity: "error", status: "fail", observed: 0.07, expected: 0.09, tolerance: 0, message: "WACC 必须大于 g", blocking: true },
    { id: "source.cxmt_main_bs_balance", scope: "source", severity: "warning", status: "fail", observed: 12.5, message: "源主预测资产负债表不平", blocking: false },
    { id: "engine.bs_balance", scope: "engine", severity: "error", status: "pass", message: "资产 = 负债 + 权益", blocking: true },
    { id: "run.terminal_share", scope: "run", severity: "info", status: "not-run", message: "终值占比未评估", blocking: false },
  ];

  it("keeps failures visible with text status, expected/observed and blocking flags", () => {
    const html = render(<CheckPanel checks={checks} />);
    expect(html).toContain("未通过");
    expect(html).toContain("通过");
    expect(html).toContain("未执行");
    expect(html).toContain("源主预测资产负债表不平");
    expect(html).toContain("阻断项");
    expect(html).toContain("非阻断");
    expect(html).toContain("±0");
  });

  it("groups scopes source → engine → run and names them in the legend", () => {
    const html = render(<CheckPanel checks={checks} />);
    const sourceIdx = html.indexOf("source.cxmt_main_bs_balance");
    const engineIdx = html.indexOf("engine.bs_balance");
    const runIdx = html.indexOf("run.wacc_gt_g");
    expect([sourceIdx, engineIdx, runIdx]).toEqual(
      [sourceIdx, engineIdx, runIdx].sort((a, b) => a - b),
    );
    expect(html).toContain("来源 source");
    expect(html).toContain("引擎 engine");
    expect(html).toContain("本次运行 run");
  });

  it("exposes warnings through an accessible status region", () => {
    const html = render(
      <CheckPanel checks={checks} warnings={[{ code: "TERMINAL_SHARE", message: "终值占 EV 94%" }]} />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("TERMINAL_SHARE");
    expect(html).toContain("终值占 EV 94%");
  });

  it("omits the warnings region entirely when there are none", () => {
    const html = render(<CheckPanel checks={checks.slice(0, 1)} />);
    expect(html).not.toContain('role="status"');
  });
});

describe("WP-13 boundary: no engine/formula logic in UI components", () => {
  const DIR = resolve(__dirname, "../../components/playground");
  it("playground components never import engine compute modules", () => {
    for (const file of ["PlaygroundShell.tsx", "AuditTabs.tsx", "EvidenceTable.tsx", "CheckPanel.tsx", "shared.ts"]) {
      const source = readFileSync(resolve(DIR, file), "utf8");
      expect(source, file).not.toMatch(/from\s+"@\/lib\/engine\//);
      expect(source, file).not.toMatch(/\bcompute\b/);
    }
  });
});
