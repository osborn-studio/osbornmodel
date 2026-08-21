/**
 * WP-27 context-only blocker：上下文排他性（divergent-sentinel）测试。
 *
 *  - 分歧哨兵：构造 engine 侧（nested 路径输入 / cashflow row.label）与
 *    workbenchContext 字段刻意分歧的结果，证明渲染路径 WACC/g、期间标签、
 *    EvidenceRecord.entityScope、审计 context.entityId 只跟随 context 字段；
 *  - 严格源扫描：CxmtWorkbench.tsx 可执行代码不出现 row.label / 硬编码实体
 *    身份；适配器 cxmtWorkbenchDisplay 不读取 nested 路径折现率。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

import { CxmtAuditView, cxmtEvidence, SeriesTable } from "@/components/models/cxmt/CxmtWorkbench";
import {
  computeCxmtWorkbench,
  cxmtDoubleBand,
  cxmtWorkbenchDisplay,
  type CxmtWorkbenchContext,
  type CxmtWorkbenchResult,
} from "@/lib/engine/models/cxmt-double-band/model";
import { initialValues } from "@/lib/models/workbench/logic";
import { getPlayground, CXMT_DOUBLE_BAND_SKILL_ID } from "@/lib/playground/registry";
import type { ModelMeta } from "@/lib/engine/types";

const WORKBENCH_SOURCE = readFileSync(
  join(process.cwd(), "components/models/cxmt/CxmtWorkbench.tsx"),
  "utf8",
);
const ADAPTER_SOURCE = readFileSync(
  join(process.cwd(), "lib/engine/models/cxmt-double-band/model.ts"),
  "utf8",
);

/** 剥离注释与字符串字面量，只留下可执行代码（与 zero-arithmetic 测试同约定）。 */
function executableSource(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
}

function defaultResult(): CxmtWorkbenchResult {
  return computeCxmtWorkbench(initialValues(cxmtDoubleBand.inputs));
}

function auditElement(result: CxmtWorkbenchResult): ReactElement {
  const { compute: _drop, ...meta } = cxmtDoubleBand;
  void _drop;
  const model = meta as unknown as ModelMeta;
  const version = getPlayground(CXMT_DOUBLE_BAND_SKILL_ID)!.version;
  return <CxmtAuditView result={result} model={model} version={version} />;
}

describe("CxmtWorkbench — 上下文排他性源扫描", () => {
  it("组件可执行代码不读取 row.label / 硬编码实体身份", () => {
    const code = executableSource(WORKBENCH_SOURCE);
    expect(code).not.toContain("row.label");
    expect(code).not.toContain(".label}");
    expect(code).not.toMatch(/entityId:\s*""/);
    expect(code).not.toMatch(/entityScope:\s*""/);
    expect(WORKBENCH_SOURCE).not.toContain('entityId: "cxmt-double-band"');
    expect(WORKBENCH_SOURCE).not.toContain('entityScope: "cxmt"');
  });

  it("审计 entityId / 证据 entityScope 唯一来源是 workbenchContext 字段", () => {
    const code = executableSource(WORKBENCH_SOURCE);
    expect(code).toContain("entityId: result.workbenchContext.entityId");
    expect(code).toContain("entityScope: ctx.entityScope");
  });

  it("cxmtWorkbenchDisplay 函数体不读取 nested 路径折现率（只读 context）", () => {
    const fn = ADAPTER_SOURCE.slice(ADAPTER_SOURCE.indexOf("export function cxmtWorkbenchDisplay"));
    const body = fn.slice(0, fn.indexOf("\nexport "));
    expect(body).not.toMatch(/nested\.cycle\.wacc|nested\.cycle\.g\b/);
    expect(body).not.toMatch(/nested\.paradigm\.wacc|nested\.paradigm\.g\b/);
    expect(body).toContain("context.cycleWacc");
    expect(body).toContain("context.paradigmWacc");
  });
});

describe("CxmtWorkbench — 分歧哨兵：路径 WACC/g 只跟随 workbenchContext", () => {
  it("context 与 nested 路径输入分歧时，display 串跟随 context", () => {
    const result = defaultResult();
    const sentinel: CxmtWorkbenchContext = Object.freeze({
      ...result.workbenchContext,
      cycleWacc: 0.111,
      cycleG: 0.022,
      paradigmWacc: 0.233,
      paradigmG: 0.033,
    });
    expect(result.cycle.inputs.wacc).not.toBe(sentinel.cycleWacc);
    expect(result.paradigm.inputs.wacc).not.toBe(sentinel.paradigmWacc);
    const display = cxmtWorkbenchDisplay(result, sentinel);
    expect(display.cycle.wacc).toBe("11.10%");
    expect(display.cycle.g).toBe("2.20%");
    expect(display.paradigm.wacc).toBe("23.30%");
    expect(display.paradigm.g).toBe("3.30%");
    // nested 引擎输入与其派生数值保持不变（引擎结果逐字节不动）。
    expect(result.outputs.cyclePerShare).toBeCloseTo(18.8925200630516, 12);
  });
});

describe("CxmtWorkbench — 分歧哨兵：期间标签只跟随 workbenchContext.periods", () => {
  it("row.label 分歧时不渲染 row.label，渲染 context.periods", () => {
    const result = defaultResult();
    const divergent: CxmtWorkbenchResult = {
      ...result,
      cashflow: result.cashflow.map((row, i) => ({ ...row, label: `WRONG-LABEL-${i}` })),
    };
    const html = renderToStaticMarkup(<SeriesTable result={divergent} />);
    expect(html).not.toContain("WRONG-LABEL");
    expect(html).toContain(result.workbenchContext.periods[0]);
    expect(html).toContain(result.workbenchContext.periods[result.workbenchContext.periods.length - 1]);
  });

  it("periods 长度不足时 fail-closed 占位，不回退 row.label", () => {
    const result = defaultResult();
    const short: CxmtWorkbenchResult = {
      ...result,
      workbenchContext: { ...result.workbenchContext, periods: Object.freeze(["FY2026E"]) },
      cashflow: result.cashflow.map((row, i) => ({ ...row, label: `FALLBACK-${i}` })),
    };
    const html = renderToStaticMarkup(<SeriesTable result={short} />);
    expect(html).not.toContain("FALLBACK-");
    expect(html).toContain("FY2026E");
    expect(html).toContain("workbenchContext.periods");
  });
});

describe("CxmtWorkbench — 分歧哨兵：实体身份只跟随 workbenchContext", () => {
  it("EvidenceRecord.entityScope 读取 ctx.entityScope（哨兵值透传）", () => {
    const result = defaultResult();
    const sentinel: CxmtWorkbenchResult = {
      ...result,
      workbenchContext: { ...result.workbenchContext, entityScope: "sentinel-scope" },
    };
    const evidence = cxmtEvidence(sentinel);
    expect(evidence.length).toBeGreaterThan(0);
    for (const e of evidence) expect(e.entityScope).toBe("sentinel-scope");
    // 哨兵不泄漏到默认结果。
    for (const e of cxmtEvidence(result)) expect(e.entityScope).toBe("cxmt");
  });

  it("canonical 实体身份：entityId=cxmt-double-band / entityScope=cxmt（frozen 回显）", () => {
    const ctx = defaultResult().workbenchContext;
    expect(ctx.entityId).toBe("cxmt-double-band");
    expect(ctx.entityScope).toBe("cxmt");
  });

  it("审计视图在哨兵实体身份下渲染成功（entityId 消费 ctx.entityId，不崩溃）", () => {
    const result = defaultResult();
    const sentinel: CxmtWorkbenchResult = {
      ...result,
      workbenchContext: { ...result.workbenchContext, entityId: "sentinel-entity", entityScope: "sentinel-scope" },
    };
    // 审计 context.entityId 读 ctx.entityId（哨兵值被消费），渲染成功；
    // EvidenceTable 不含 entityScope 列，scope 排他性由记录级断言覆盖。
    expect(() => renderToStaticMarkup(auditElement(sentinel))).not.toThrow();
    for (const e of cxmtEvidence(sentinel)) expect(e.entityScope).toBe("sentinel-scope");
  });
});
