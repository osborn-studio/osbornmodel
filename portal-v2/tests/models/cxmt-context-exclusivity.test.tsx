/**
 * WP-27 context-only blocker：上下文排他性（divergent-sentinel）测试。
 *
 *  - 分歧哨兵：构造 engine 侧（nested 路径输入 / cashflow row.label）与
 *    workbenchContext 字段刻意分歧的结果，证明渲染路径 WACC/g、期间标签、
 *    EvidenceRecord.entityScope、审计 context.entityId 只跟随 context 字段；
 *  - 严格源扫描：CxmtWorkbench.tsx 可执行代码不出现 row.label / 硬编码实体
 *    身份；适配器 cxmtWorkbenchDisplay 不读取 nested 路径折现率。
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

import { CxmtAuditView, cxmtEvidence, buildCxmtAuditContext, SeriesTable } from "@/components/models/cxmt/CxmtWorkbench";
import { toValuationRunResult } from "@/lib/playground/audit-envelope";

// 委托真实实现并捕获调用参数：直接断言 toValuationRunResult 收到的
// context.entityId 正是哨兵值（而不是仅 no-throw 渲染）。
vi.mock("@/lib/playground/audit-envelope", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/playground/audit-envelope")>();
  return {
    ...actual,
    toValuationRunResult: vi.fn((input: Parameters<typeof actual.toValuationRunResult>[0]) =>
      actual.toValuationRunResult(input),
    ),
  };
});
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

  it("审计 entityId 唯一入口是 buildCxmtAuditContext helper（组件必须调用）", () => {
    const code = executableSource(WORKBENCH_SOURCE);
    expect(code).toContain("entityId: result.workbenchContext.entityId");
    expect(code).toContain("entityScope: ctx.entityScope");
    // CxmtAuditView 可执行代码通过 helper 构建审计上下文，不内联拼装。
    const auditView = code.slice(code.indexOf("export function CxmtAuditView"));
    expect(auditView).toContain("buildCxmtAuditContext(result)");
  });

  it("可执行代码不硬编码审计实体身份（entityId/entityScope 字面量禁止）", () => {
    // 对全量源码（含注释/文案）扫描：任何 entityId/entityScope 的字符串字面量
    // 赋值（含空串）都视为硬编码实体身份，一律禁止。
    expect(WORKBENCH_SOURCE).not.toMatch(/entityId:\s*"[^"]*"/);
    expect(WORKBENCH_SOURCE).not.toMatch(/entityScope:\s*"[^"]*"/);
    expect(WORKBENCH_SOURCE).not.toContain('entityId: "cxmt-double-band"');
    expect(WORKBENCH_SOURCE).not.toContain('entityScope: "cxmt"');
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
  it("row.label 分歧且长度相等时渲染 context.periods（哨兵逐位断言）", () => {
    const result = defaultResult();
    const divergent: CxmtWorkbenchResult = {
      ...result,
      cashflow: result.cashflow.map((row, i) => ({ ...row, label: `WRONG-LABEL-${i}` })),
    };
    expect(divergent.workbenchContext.periods.length).toBe(divergent.cashflow.length);
    const html = renderToStaticMarkup(<SeriesTable result={divergent} />);
    expect(html).not.toContain("WRONG-LABEL");
    for (const period of divergent.workbenchContext.periods) expect(html).toContain(period);
  });

  it("periods 更短时 fail-closed：可访问告警 + 表格抑制，绝不回退 row.label", () => {
    const result = defaultResult();
    const short: CxmtWorkbenchResult = {
      ...result,
      workbenchContext: { ...result.workbenchContext, periods: Object.freeze(["FY2026E"]) },
      cashflow: result.cashflow.map((row, i) => ({ ...row, label: `FALLBACK-${i}` })),
    };
    const html = renderToStaticMarkup(<SeriesTable result={short} />);
    // 显式可访问告警，携带两侧长度。
    expect(html).toContain("workbenchContext.periods 与 cashflow 行数不一致");
    expect(html).toContain("表格已抑制");
    expect(html).toMatch(/长度（1）/);
    expect(html).toMatch(new RegExp(`行数（${short.cashflow.length}）`));
    // fail-closed：不渲染表格、不渲染任何行数据、不回退 row.label。
    expect(html).not.toContain("<table");
    expect(html).not.toContain("FALLBACK-");
    expect(html).not.toContain(fmtCell(short.cashflow[0].cycleFcff));
  });

  it("periods 更长时 fail-closed：多余期间绝不静默忽略", () => {
    const result = defaultResult();
    const extra = "FY2099E-EXTRA";
    const longer: CxmtWorkbenchResult = {
      ...result,
      workbenchContext: {
        ...result.workbenchContext,
        periods: Object.freeze([...result.workbenchContext.periods, extra]),
      },
    };
    const html = renderToStaticMarkup(<SeriesTable result={longer} />);
    expect(html).toContain("workbenchContext.periods 与 cashflow 行数不一致");
    expect(html).toContain("表格已抑制");
    expect(html).toMatch(new RegExp(`长度（${longer.workbenchContext.periods.length}）`));
    expect(html).toMatch(/行数（\d+）/);
    expect(html).not.toContain("<table");
    // 多余期间与任何行数据都不出现（不忽略告警式渲染，也不截断渲染）。
    expect(html).not.toContain(extra);
    expect(html).not.toContain(fmtCell(longer.cashflow[0].cyclePv));
  });
});

/** 与组件 fmt2 一致的数值格式化（用于断言行数据确实未渲染）。 */
function fmtCell(n: unknown): string {
  return typeof n === "number" && Number.isFinite(n) ? n.toFixed(2) : "—";
}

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

  it("分歧哨兵：toValuationRunResult 收到的 context.entityId 正是该哨兵值", () => {
    const result = defaultResult();
    const sentinelEntityId = "divergent-audit-entity-sentinel-27b";
    const sentinel: CxmtWorkbenchResult = {
      ...result,
      workbenchContext: { ...result.workbenchContext, entityId: sentinelEntityId, entityScope: "sentinel-scope" },
    };
    expect(sentinelEntityId).not.toBe(result.workbenchContext.entityId);

    // 直接断言 helper 输出（纯函数）。
    const auditContext = buildCxmtAuditContext(sentinel);
    expect(auditContext.entityId).toBe(sentinelEntityId);
    expect(auditContext.currency).toBe(sentinel.workbenchContext.currency);
    expect(auditContext.unit).toBe(sentinel.workbenchContext.unitPerShareEvidence);

    // 直接断言组件渲染路径上 toValuationRunResult 收到的 context.entityId
    // 正是哨兵值（不只是 no-throw 渲染）。
    const spy = vi.mocked(toValuationRunResult);
    spy.mockClear();
    const html = renderToStaticMarkup(auditElement(sentinel));
    expect(spy).toHaveBeenCalledTimes(1);
    const call = spy.mock.calls[0][0];
    expect(call.context?.entityId).toBe(sentinelEntityId);
    expect(call.context?.currency).toBe(sentinel.workbenchContext.currency);
    expect(call.context?.unit).toBe(sentinel.workbenchContext.unitPerShareEvidence);
    expect(call.result).toBe(sentinel);
    expect(html).toContain("长鑫双区间审计视图");
    // 哨兵不泄漏到默认结果。
    for (const e of cxmtEvidence(sentinel)) expect(e.entityScope).toBe("sentinel-scope");
  });
});
