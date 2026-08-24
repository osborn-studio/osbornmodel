// WP-27 final（Blocker 4）：CxmtWorkbench 零算术源扫描 + 渲染上下文断言。
//  - 严格源扫描：组件源码（剥离注释与字符串字面量后）不允许出现任何算术
//    运算符（* / % 与二元 + -）、Math.* 或 `* 100` 一类的百分比换算——
//    数值换算/单位拼接只允许发生在适配器投影层（model.ts）；
//  - 渲染断言：currentPrice、资本结构、期间、单位、双路径 WACC/g、折现
//    惯例全部来自 workbenchContext / workbenchDisplay 回显串。

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

import { CxmtAuditView, cxmtEvidence, SeriesTable } from "@/components/models/cxmt/CxmtWorkbench";
import { computeCxmtWorkbench } from "@/lib/engine/models/cxmt-double-band/model";
import { cxmtDoubleBand } from "@/lib/engine/models/cxmt-double-band/model";
import { initialValues } from "@/lib/models/workbench/logic";
import { getPlayground, CXMT_DOUBLE_BAND_SKILL_ID } from "@/lib/playground/registry";
import type { ModelMeta } from "@/lib/engine/types";

const SOURCE = readFileSync(
  join(process.cwd(), "components/models/cxmt/CxmtWorkbench.tsx"),
  "utf8",
);

/** 剥离块注释 / 行注释 / 全部字符串字面量，只留下可执行代码。 */
function executableSource(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
}

describe("CxmtWorkbench — 零算术源扫描", () => {
  it("源码中不存在 `* 100` / `Math.` / 任何乘法或取模", () => {
    expect(SOURCE).not.toContain("* 100");
    expect(SOURCE).not.toContain("100 *");
    expect(SOURCE).not.toMatch(/Math\./);
    const code = executableSource(SOURCE);
    expect(code).not.toMatch(/[*%]/);
  });

  it("可执行代码（剥离注释/字符串/JSX 标签后）不存在除法或二元加减", () => {
    // 移除 JSX 自闭合 /> 与闭合标签 </tag>（非除法运算）。
    const code = executableSource(SOURCE).replace(/\/?>/g, ">").replace(/<\//g, "<");
    expect(code).not.toMatch(/\//);
    // 二元加减：空格分隔的运算或数字邻接运算（连字符属性名如 aria-label 不算）。
    expect(code).not.toMatch(/[)\w]\s+[-+]\s+[\w(]/);
    expect(code).not.toMatch(/\d\s*[-+]\s*\d/);
  });

  it("模板插值内部（${...}）不包含任何算术运算符", () => {
    for (const m of SOURCE.matchAll(/\$\{([^}]*)\}/g)) {
      expect(m[1], `插值 \${${m[1]}} 不得含算术`).not.toMatch(/\d\s*[-+*/%]|[*%]/);
    }
  });

  it("源码不自嵌任何单位/币种/期间/折现惯例数据值（全部来自 context/display 回显）", () => {
    for (const banned of ["CNY", "亿元", "亿股", "元/股", "FY20", "mid-year", "CNY/share"]) {
      expect(SOURCE, `CxmtWorkbench.tsx 不得包含数据值字面量 ${banned}`).not.toContain(banned);
    }
  });
});

function defaultAuditElement(): ReactElement {
  const result = computeCxmtWorkbench(initialValues(cxmtDoubleBand.inputs));
  const { compute: _drop, ...meta } = cxmtDoubleBand;
  void _drop;
  const model = meta as unknown as ModelMeta;
  const version = getPlayground(CXMT_DOUBLE_BAND_SKILL_ID)!.version;
  return <CxmtAuditView result={result} model={model} version={version} />;
}

describe("CxmtWorkbench — 渲染上下文断言（全部来自 echo/display 字段）", () => {
  it("现价 / 资本结构 / 单位 / 期间 / 折现惯例从回显渲染", () => {
    const html = renderToStaticMarkup(defaultAuditElement());
    expect(html).toContain("52.95"); // currentPrice（echo，含单位）
    expect(html).toContain("共享资本结构");
    expect(html).toContain("CNY");
    expect(html).toContain("亿元");
    expect(html).toContain("元/股");
    expect(html).toContain("FY2026E");
    expect(html).toContain("mid-year");
  });

  it("双路径 WACC/g 以适配器预格式化百分比渲染（无组件内换算痕迹）", () => {
    const result = computeCxmtWorkbench(initialValues(cxmtDoubleBand.inputs));
    const html = renderToStaticMarkup(defaultAuditElement());
    expect(html).toContain(result.workbenchDisplay.cycle.wacc);
    expect(html).toContain(result.workbenchDisplay.cycle.g);
    expect(html).toContain(result.workbenchDisplay.paradigm.wacc);
    expect(html).toContain(result.workbenchDisplay.paradigm.g);
    expect(html).toContain(result.workbenchDisplay.capitalStructure.currentPrice);
    expect(html).toContain(result.workbenchDisplay.capitalStructure.periods);
    expect(html).toContain(result.workbenchDisplay.band.lower);
    expect(html).toContain(result.workbenchDisplay.band.upper);
  });

  it("适配器 display 是百分比的唯一换算点（×100 只出现在 model.ts）", () => {
    const adapterSource = readFileSync(
      join(process.cwd(), "lib/engine/models/cxmt-double-band/model.ts"),
      "utf8",
    );
    expect(adapterSource).toContain("n * 100");
    expect(SOURCE).not.toContain("n * 100");
  });

  it("FCFF/PV 序列表头从 display.series 渲染（单位串不自嵌）", () => {
    const result = computeCxmtWorkbench(initialValues(cxmtDoubleBand.inputs));
    // 序列表在非活动 tab 内，直接渲染 SeriesTable 验证表头来自 display 投影。
    const html = renderToStaticMarkup(<SeriesTable result={result} />);
    expect(html).toContain(result.workbenchDisplay.series.cycleFcffHeader);
    expect(html).toContain(result.workbenchDisplay.series.cyclePvHeader);
    expect(html).toContain(result.workbenchDisplay.series.paradigmFcffHeader);
    expect(html).toContain(result.workbenchDisplay.series.paradigmPvHeader);
    expect(html).toContain(result.workbenchDisplay.series.periodHeader);
  });

  it("EvidenceRecord 的 unit/currency/period 来自 workbenchContext 回显", () => {
    const result = computeCxmtWorkbench(initialValues(cxmtDoubleBand.inputs));
    const evidence = cxmtEvidence(result);
    expect(evidence).toHaveLength(2);
    for (const e of evidence) {
      expect(e.unit).toBe(result.workbenchContext.unitPerShareEvidence);
      expect(e.currency).toBe(result.workbenchContext.currency);
      expect(e.period).toBe(result.workbenchContext.periodLabel);
      expect(e.claim).toContain(result.workbenchContext.unitPerShare);
    }
  });
});
