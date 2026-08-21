// WP-23（0.10.0）：valuation-model-core 工作台组件测试。
// node 环境（无 jsdom）：用 renderToStaticMarkup 断言可访问标记与审计数据，
// 交互（tabs 键盘轮转）由共享组件 tests/playground/components.test.tsx 覆盖。
// 组件不得含公式：这里同时断言审计数值与引擎直算逐位一致（adapter 零重算），
// 并覆盖 a11y（ARIA tabs / caption / 状态双通道）与窄布局（横向滚动容器）。

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BalanceSheetTable,
  CashFlowTable,
  CoreAuditView,
  coreEvidence,
  DcfTable,
  SensitivityTable,
  StatementTable,
  default as CoreWorkbench,
} from "@/components/models/valuation-model-core/CoreWorkbench";
import { WorkbenchForm } from "@/components/models/workbench/WorkbenchForm";
import { getModel } from "@/lib/engine/registry";
import {
  computeValuationModelCore,
  VALUATION_MODEL_CORE_DEFAULTS,
} from "@/lib/engine/models/valuation-model-core";
import { getActiveRelease } from "@/lib/engine/versions";

const model = (() => {
  const m = getModel("valuation-model-core")!;
  return {
    id: m.id, name: m.name, currency: m.currency, description: m.description,
    inputs: m.inputs, outputs: m.outputs, version: m.version,
    inputSchemaVersion: m.inputSchemaVersion, outputSchemaVersion: m.outputSchemaVersion,
  };
})();

const release = getActiveRelease("valuation-model-core")!;

const VERSION = {
  skillVersion: "0.1.0",
  engineVersion: release.version,
  inputSchemaVersion: release.inputSchemaVersion,
  outputSchemaVersion: release.outputSchemaVersion,
  sourceModelVersion: "valuation_model.xlsx",
  releaseDigest: "sha256:" + "c".repeat(64),
};

// 经 registry（带审计层）取结果，与生产 compute 路由同一来源。
const result = getModel("valuation-model-core")!.compute({ ...VALUATION_MODEL_CORE_DEFAULTS }) as unknown as Parameters<
  typeof CoreAuditView
>[0]["result"];

const statementResult = getModel("valuation-model-core")!.compute({
  ...VALUATION_MODEL_CORE_DEFAULTS,
  mode: "statement",
}) as unknown as Parameters<typeof CoreAuditView>[0]["result"];

function render(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

describe("CoreAuditView（共享 shell 审计报告 — assumption 模式）", () => {
  const html = render(<CoreAuditView result={result} model={model} version={VERSION} />);

  it("摘要页展示估值结论、版本元组、币种与单位", () => {
    expect(html).toContain(result.outputs.equityValue.toFixed(2));
    expect(html).toContain(result.outputs.enterpriseValue.toFixed(2));
    expect(html).toContain(result.outputs.perShare.toFixed(3));
    expect(html).toContain("CNY/share");
    expect(html).toContain("0.10.0");
    expect(html).toContain("1.1.0"); // 输入/输出 schema 版本
    expect(html).toContain("valuation_model.xlsx");
    expect(html).toContain("审计报告");
  });

  it("ARIA tabs：审计视图全集、命名 tablist、仅首面板可见", () => {
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="通用估值核心审计视图"');
    for (const label of [
      "摘要", "预测损益表", "资产负债表（roll-forward）", "现金流量表",
      "DCF 输出", "敏感性（WACC × g）", "校验与警告", "证据", "来源与限制",
    ]) {
      expect(html).toContain(label);
    }
    expect((html.match(/aria-selected="false"/g) ?? []).length).toBe(8);
    expect(html).toContain('role="tabpanel"');
  });

  it("审计数值与引擎直算逐位一致（组件零重算）", () => {
    const direct = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    expect(result.outputs.perShare).toBe(direct.outputs.perShare);
    expect(html).toContain(direct.outputs.equityValue.toFixed(2));
  });
});

describe("StatementTable（预测损益表 — 窄布局与两种模式）", () => {
  it("损益行含经营科目列，位于带 caption 的横向滚动容器（min-width + tabIndex）", () => {
    const html = render(<StatementTable rows={result.schedules.income} />);
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("min-w-[720px]");
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("预测期损益表与经营科目");
    for (const label of ["收入", "EBIT", "NOPAT（=净利）", "D&amp;A", "CapEx", "ΔWC", "FCFF"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("undefined");
    expect(html).not.toContain("NaN");
  });

  it("statement 模式：同一套损益表（六序列内洽，经营科目可得）", () => {
    const html = render(<StatementTable rows={statementResult.schedules.income} />);
    expect(html).toContain("NOPAT（=净利）");
    expect(statementResult.schedules.income.every((row) => row.revenue !== undefined)).toBe(true);
  });
});

describe("BalanceSheetTable / CashFlowTable（真·三表 roll-forward 日程）", () => {
  it("资产负债表：现金/PP&E/营运资本资产侧与债务/权益负债权益侧独立列示，横向滚动容器", () => {
    const html = render(<BalanceSheetTable rows={result.schedules.balance} delta={result.outputs.balanceSheetDelta} />);
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("min-w-[840px]");
    expect(html).toContain('tabindex="0"');
    for (const label of ["现金", "PP&amp;E", "营运资本", "资产合计", "债务（含循环贷记）", "权益（留存收益滚存）", "负债 + 权益合计", "配平偏差"]) {
      expect(html).toContain(label);
    }
    // 期末资产与负债+权益均渲染（引擎 roll-forward 数值引用）。
    const last = result.schedules.balance.at(-1)!;
    expect(html).toContain(last.assets.toFixed(2));
    expect(html).toContain(last.liabilitiesAndEquity.toFixed(2));
  });

  it("现金流量表：经营/投资/融资与现金桥，横向滚动容器", () => {
    const html = render(<CashFlowTable rows={result.schedules.cashFlow} />);
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("min-w-[900px]");
    expect(html).toContain('tabindex="0"');
    for (const label of ["净利（NOPAT）", "+ D&amp;A", "− ΔWC", "− CapEx", "= FCFF", "循环贷记提取", "现金扫偿", "现金净变动", "期末现金"]) {
      expect(html).toContain(label);
    }
  });

  it("口径限制（无杠杆/无扫偿/不分红/来源工作簿）在 limitations 中披露", () => {
    const joined = result.schedules.limitations.join("; ");
    expect(joined).toContain("无杠杆");
    expect(joined).toContain("cashSweep = 0");
    expect(joined).toContain("不模拟分红");
    expect(joined).toContain("来源工作簿");
  });
});

describe("CoreAuditView — statement 模式", () => {
  it("视图入口齐全，勾稽校验进入 checks（无 scope-limited 告警）", () => {
    const html = render(<CoreAuditView result={statementResult} model={model} version={VERSION} />);
    expect(html).toContain("校验与警告");
    expect(statementResult.checks.find((c) => c.id === "run.statement_fcff_consistency")!.status).toBe("pass");
    expect(statementResult.structuredWarnings.map((w) => w.code)).not.toContain("STATEMENT_MODE_SCOPE_LIMITED");
  });
});

describe("coreEvidence（估值结论证据）", () => {
  it("覆盖 EV/股权/每股/终值占比，epistemicStatus 不被改标为 fact", () => {
    const evidence = coreEvidence(result);
    expect(evidence.map((e) => e.id)).toEqual(["core-ev", "core-equity", "core-per-share", "core-terminal-share"]);
    for (const e of evidence) expect(e.epistemicStatus).toBe("inference");
    expect(evidence.every((e) => e.entityScope === "valuation-model-core" && e.currency === "CNY")).toBe(true);
  });
});

describe("WP-23 0.10.0：三表 / DCF / 敏感性版本化输出视图", () => {
  it("schedules：损益 / 资产负债 / 现金流 / DCF 明细全部由引擎输出引用（零重算）", () => {
    expect(result.schedules.income.map((r) => r.label)).toEqual(result.cashflow.map((r) => r.label));
    for (const row of result.schedules.income) {
      expect(row.revenue).toBeDefined();
    }
    // roll-forward 不变量：资产侧（cash+ppe+wc）与负债权益侧（debt+equity）独立累计后相等。
    for (const row of result.schedules.balance) {
      expect(row.assets).toBeCloseTo(row.cash + row.ppe + row.workingCapital, 9);
      expect(row.liabilitiesAndEquity).toBeCloseTo(row.debt + row.equity, 9);
      expect(row.assets).toBeCloseTo(row.liabilitiesAndEquity, 9);
    }
    // 现金流量表勾稽：netChange = FCFF + revolver − sweep；endingCash 滚存。
    let cash = Number(VALUATION_MODEL_CORE_DEFAULTS.openingCash);
    for (const row of result.schedules.cashFlow) {
      expect(row.netChangeInCash).toBeCloseTo(row.fcff + row.revolverDraw - row.cashSweep, 9);
      cash += row.netChangeInCash;
      expect(row.endingCash).toBeCloseTo(cash, 9);
    }
    expect(result.schedules.dcf.perShare).toBe(result.outputs.perShare);
    expect(result.schedules.dcf.discountConvention).toBe("mid-year");
    expect(result.schedules.dcf.terminalMethod).toBe("gordon");
  });

  it("sensitivityGrid：版本化输出（进入 outputHash）；基准格等于本次运行 perShare；WACC ≤ g 格点为 null", () => {
    const grid = result.sensitivityGrid;
    expect(result.sensitivity[0]).toEqual(grid);
    expect(grid.rows.length).toBeGreaterThanOrEqual(3);
    expect(grid.cols).toHaveLength(5);
    expect(grid.values[grid.baseRowIndex!][grid.baseColIndex!]).toBe(result.outputs.perShare);
    // 默认 wacc=10% / g=2.5% 下全部格点有效；窄区间（wacc=5%, g=4%）出现无效格。
    const tight = getModel("valuation-model-core")!.compute({
      ...VALUATION_MODEL_CORE_DEFAULTS, wacc: 0.05, terminalGrowth: 0.04,
    }) as unknown as Parameters<typeof CoreAuditView>[0]["result"];
    expect(tight.sensitivityGrid.values.flat().filter((v) => v === null).length).toBeGreaterThan(0);
  });

  it("DcfTable / SensitivityTable 渲染（含边界内坐标与无效格标注）", () => {
    const dcfHtml = render(<DcfTable dcf={result.schedules.dcf} />);
    expect(dcfHtml).toContain("mid-year");
    expect(dcfHtml).toContain("Gordon");
    expect(dcfHtml).toContain(result.outputs.pvTerminal.toFixed(2));
    const sens = render(<SensitivityTable grid={result.sensitivityGrid} />);
    expect(sens).toContain("（基准）");
    expect(sens).toContain(result.outputs.perShare.toFixed(3));
    const tight = getModel("valuation-model-core")!.compute({
      ...VALUATION_MODEL_CORE_DEFAULTS, wacc: 0.05, terminalGrowth: 0.04,
    }) as unknown as Parameters<typeof CoreAuditView>[0]["result"];
    expect(render(<SensitivityTable grid={tight.sensitivityGrid} />)).toContain("无效（WACC ≤ g）");
  });
});

describe("WP-23 0.10.0：statement 模式一等 text-series 输入（可访问 textarea）", () => {
  it("六个报表序列渲染为带 aria-label 的多行文本输入，而不是空下拉", () => {
    const groups = [...new Set(model.inputs.map((f) => f.group))].map((g) => [g, model.inputs.filter((f) => f.group === g)]) as [string, typeof model.inputs][];
    const html = render(
      <WorkbenchForm
        vals={{ mode: "statement", statementFcff: "164; 179; 194" }}
        groups={groups}
        baseline={null}
        loading={false}
        result={null}
        visible={(f) => !f.dependsOn || String(f.dependsOn) === String(f.dependsValue) || (f.dependsOn === "mode" && f.dependsValue === "statement")}
        setField={() => {}}
        run={() => {}}
        setBaseline={() => {}}
      />,
    );
    expect(html).toContain("<textarea");
    expect(html).toContain('aria-label="预测期 FCFF 序列"');
    expect(html).not.toMatch(/<select[^>]*>\s*<\/select>/);
    expect(html).toContain("164; 179; 194");
  });

  it("引擎声明面：statementFcff 等六个序列均为一等 text-series 类型（无 options 的 select 特例已移除）", () => {
    const series = model.inputs.filter((f) => f.key.startsWith("statement"));
    expect(series.map((f) => f.key).sort()).toEqual([
      "statementCapex", "statementDa", "statementDeltaWc", "statementEbit", "statementFcff", "statementRevenue",
    ]);
    for (const f of series) {
      expect(f.type).toBe("text-series");
      expect(f.options).toBeUndefined();
    }
    expect(model.inputs.some((f) => f.type === "select" && (f.options?.length ?? 0) === 0)).toBe(false);
  });
});

describe("CoreWorkbench（外壳头部）", () => {
  it("渲染 PlaygroundShell：skill 身份、版本元组与运行状态", () => {
    const html = render(
      <CoreWorkbench model={model} version={VERSION} skillId="equity.valuation-model-core" durableRunsEnabled={false} />,
    );
    expect(html).toContain("equity.valuation-model-core");
    expect(html).toContain(model.name);
    expect(html).toContain("引擎版本");
    expect(html).toContain("未运行"); // 初始无结果
    expect(html).not.toContain("审计报告"); // 无结果时不渲染审计区
  });

  it("服务端 initialResult 注入：挂载即渲染审计报告与三表（初始有用 UI，无 effect 驱动的重算）", () => {
    const html = render(
      <CoreWorkbench
        model={model}
        version={VERSION}
        skillId="equity.valuation-model-core"
        initialResult={result as unknown as Parameters<typeof CoreWorkbench>[0]["initialResult"]}
        durableRunsEnabled={false}
      />,
    );
    expect(html).toContain("审计报告");
    expect(html).not.toContain("未运行");
    expect(html).toContain(result.outputs.perShare.toFixed(3));
  });
});

describe("WP-23 第三轮修复（blocker E）：挂载不发起计算 / effect 不驱动状态更新", () => {
  const PRODUCTION_FILES = [
    "components/models/workbench/ModelWorkbench.tsx",
    "components/models/valuation-model-core/CoreWorkbench.tsx",
    "components/models/blth/BlthWorkbench.tsx",
  ];

  it("变更的生产 workbench 文件不含 effect / 微任务 / 宏任务调度与 hooks eslint 抑制（不变量，防复发）", () => {
    for (const rel of PRODUCTION_FILES) {
      const src = readFileSync(resolve(__dirname, "../..", rel), "utf8");
      expect(src, rel).not.toMatch(/\buseEffect\b/);
      expect(src, rel).not.toMatch(/queueMicrotask|setTimeout\s*\(/);
      expect(src, rel).not.toMatch(/eslint-disable/);
    }
  });

  it("初始结果来自服务端 prop（state 初始化），挂载渲染不产生 fetch（node 静态渲染无任何网络）", () => {
    // renderToStaticMarkup 不执行 effect；断言初始结果在首次渲染即出现，
    // 即它来自 props/state 初始化，而非任何挂载期计算路径。
    const html = renderToStaticMarkup(
      <CoreWorkbench
        model={model}
        version={VERSION}
        skillId="equity.valuation-model-core"
        initialResult={result as unknown as Parameters<typeof CoreWorkbench>[0]["initialResult"]}
        durableRunsEnabled={true}
      />,
    );
    expect(html).toContain("审计报告");
    // 摘要面板（AuditTabs 首个可见面板）引用引擎输出，非任何挂载期计算路径的产物。
    expect(html).toContain(result.outputs.equityValue.toFixed(2));
  });
});
