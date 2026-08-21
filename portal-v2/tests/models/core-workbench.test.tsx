// WP-23：valuation-model-core 工作台组件测试。
// node 环境（无 jsdom）：用 renderToStaticMarkup 断言可访问标记与审计数据，
// 交互（tabs 键盘轮转）由共享组件 tests/playground/components.test.tsx 覆盖。
// 组件不得含公式：这里同时断言审计数值与引擎直算逐位一致（adapter 零重算），
// 并覆盖 a11y（ARIA tabs / caption / 状态双通道）与窄布局（横向滚动容器）。

import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BalanceSheetTable, CoreAuditView, coreEvidence, DcfTable, SensitivityTable, StatementTable, default as CoreWorkbench } from "@/components/models/valuation-model-core/CoreWorkbench";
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
const result = getModel("valuation-model-core")!.compute({ ...VALUATION_MODEL_CORE_DEFAULTS }) as Parameters<
  typeof CoreAuditView
>[0]["result"];

const statementResult = getModel("valuation-model-core")!.compute({
  ...VALUATION_MODEL_CORE_DEFAULTS,
  mode: "statement",
  statementFcff: "120; 180; 240; 300; 360",
}) as Parameters<typeof CoreAuditView>[0]["result"];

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
    expect(html).toContain("0.9.0");
    expect(html).toContain("valuation_model.xlsx");
    expect(html).toContain("审计报告");
  });

  it("ARIA tabs：五个审计视图、命名 tablist、仅首面板可见", () => {
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="通用估值核心审计视图"');
    for (const label of ["摘要", "预测损益与现金流", "资产负债表（构造性）", "DCF 输出", "敏感性（WACC × g）", "校验与警告", "证据", "来源与限制"]) {
      expect(html).toContain(label);
    }
    expect((html.match(/aria-selected="false"/g) ?? []).length).toBe(7);
    expect(html).toContain('role="tabpanel"');
  });

  it("五个审计视图全部注册（含配平/现金桥校验与来源限制视图；隐藏面板内容由共享 tabs 惰性渲染）", () => {
    // AuditTabs 仅渲染当前面板；校验内容的存在性由 audit 层测试 + 共享 CheckPanel
    // 测试保证，这里钉住视图入口完整（不得裁剪审计视图）。
    for (const label of ["校验与警告", "证据", "来源与限制", "预测损益与现金流", "资产负债表（构造性）", "DCF 输出", "敏感性（WACC × g）"]) {
      expect(html).toContain(label);
    }
    expect((html.match(/aria-selected="false"/g) ?? []).length).toBe(7);
  });

  it("审计数值与引擎直算逐位一致（组件零重算）", () => {
    const direct = computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS });
    expect(result.outputs.perShare).toBe(direct.outputs.perShare);
    expect(html).toContain(direct.outputs.equityValue.toFixed(2));
  });
});

describe("StatementTable（预测报表与现金流 — 窄布局与两种模式）", () => {
  it("assumption 模式：含经营科目列，位于带 caption 的横向滚动容器（min-width + tabIndex）", () => {
    const html = render(<StatementTable rows={result.cashflow} />);
    expect(html).toContain("overflow-x-auto");
    expect(html).toContain("min-w-[720px]");
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("预测期报表科目与现金流（金额单位 ¥亿）");
    for (const label of ["收入", "EBIT", "NOPAT", "FCFF", "折现 FCFF"]) {
      expect(html).toContain(label);
    }
  });

  it("statement 模式：不出现经营科目列（报表口径受限，逐行显示 — 占位）", () => {
    const html = render(<StatementTable rows={statementResult.cashflow} />);
    expect(html).toContain("FCFF");
    expect(html).not.toContain("NOPAT");
    // 非经营科目单元格以 — 占位（不渲染 undefined）。
    expect(html).not.toContain("undefined");
    expect(html).not.toContain("NaN");
  });
});

describe("CoreAuditView — statement 模式", () => {
  it("视图入口与披露齐全（口径限制告警由 audit 层产出并进入校验视图）", () => {
    const html = render(<CoreAuditView result={statementResult} model={model} version={VERSION} />);
    expect(html).toContain("校验与警告");
    expect(statementResult.structuredWarnings.map((w) => w.code)).toContain("STATEMENT_MODE_SCOPE_LIMITED");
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

describe("WP-23 复审修复：三表 / DCF / 敏感性交付视图", () => {
  it("schedules：损益行、构造性资产负债表与 DCF 明细全部由引擎输出引用（零重算）", () => {
    expect(result.schedules.income.map((r) => r.year)).toEqual(result.cashflow.map((r) => r.label));
    for (const row of result.schedules.income) {
      expect(row.revenue).toBeDefined();
    }
    // 构造性轧差：资产 = 净债务 + 累计 FCFF，与逐行 fcff 累计一致。
    let cumulative = 0;
    result.cashflow.forEach((row, i) => {
      cumulative += row.fcff as number;
      expect(result.schedules.balance[i].cumulativeFcff).toBeCloseTo(Math.round((cumulative + Number.EPSILON) * 1e6) / 1e6, 6);
      expect(result.schedules.balance[i].assets).toBe(result.schedules.balance[i].liabilitiesAndEquity);
    });
    expect(result.schedules.dcf.perShare).toBe(result.outputs.perShare);
    expect(result.schedules.dcf.discountConvention).toBe("mid-year");
    expect(result.schedules.dcf.terminalMethod).toBe("gordon");
    expect(result.schedules.limitations.join("; ")).toContain("构造性轧差口径");
  });

  it("sensitivityGrid：每格 = 冻结引擎重执行；基准格等于本次运行 perShare；WACC ≤ g 格点为 null", () => {
    const grid = result.sensitivityGrid;
    expect(grid.rows).toHaveLength(5);
    expect(grid.cols).toHaveLength(5);
    expect(grid.values[grid.baseRowIndex][grid.baseColIndex]).toBe(result.outputs.perShare);
    // 默认 wacc=10% / g=2.5% 下全部格点有效；窄区间（wacc=5%, g=4%）出现无效格。
    const tight = getModel("valuation-model-core")!.compute({
      ...VALUATION_MODEL_CORE_DEFAULTS, wacc: 0.05, terminalGrowth: 0.04,
    }) as Parameters<typeof CoreAuditView>[0]["result"];
    expect(tight.sensitivityGrid.values.flat().filter((v) => v === null).length).toBeGreaterThan(0);
    // 抽查一格：与直接调用冻结引擎一致（组件/审计层零公式复制）。
    const wacc = grid.rows[0];
    const g = grid.cols[4];
    if (wacc > g) {
      expect(grid.values[0][4]).toBe(computeValuationModelCore({ ...VALUATION_MODEL_CORE_DEFAULTS, wacc, terminalGrowth: g }).outputs.perShare);
    }
  });

  it("BalanceSheetTable / DcfTable / SensitivityTable 渲染派生日程标注与口径限制（不冒充完整三表）", () => {
    const bs = render(<BalanceSheetTable rows={result.schedules.balance} delta={result.outputs.balanceSheetDelta} />);
    expect(bs).toContain("净债务（负债侧 plug）");
    expect(bs).toContain("累计 FCFF（权益侧轧差）");
    expect(bs).toContain("不得解读为完整预测资产负债表");
    const dcfHtml = render(<DcfTable dcf={result.schedules.dcf} />);
    expect(dcfHtml).toContain("mid-year");
    expect(dcfHtml).toContain("Gordon");
    expect(dcfHtml).toContain(result.outputs.pvTerminal.toFixed(2));
    const sens = render(<SensitivityTable grid={result.sensitivityGrid} />);
    expect(sens).toContain("（基准）");
    expect(sens).toContain(result.outputs.perShare.toFixed(3));
    const tight = getModel("valuation-model-core")!.compute({
      ...VALUATION_MODEL_CORE_DEFAULTS, wacc: 0.05, terminalGrowth: 0.04,
    }) as Parameters<typeof CoreAuditView>[0]["result"];
    expect(render(<SensitivityTable grid={tight.sensitivityGrid} />)).toContain("无效（WACC ≤ g）");
  });

  it("statement 模式：损益行不含经营科目，且限制披露进入 limitations", () => {
    expect(statementResult.schedules.income.every((r) => r.revenue === undefined)).toBe(true);
    expect(statementResult.schedules.limitations.join("; ")).toContain("经营科目");
  });
});

describe("WP-23 复审修复：statement 模式自由文本输入（可访问 textarea，非空 select）", () => {
  it("statementFcff 渲染为带 aria-label 的多行文本输入，而不是空下拉", () => {
    const groups = [...new Set(model.inputs.map((f) => f.group))].map((g) => [g, model.inputs.filter((f) => f.group === g)]) as [string, typeof model.inputs][];
    const html = render(
      <WorkbenchForm
        vals={{ mode: "statement", statementFcff: "120; 180; 240" }}
        groups={groups}
        baseline={null}
        loading={false}
        result={null}
        visible={(f) => !f.dependsOn || f.dependsOn === "mode"}
        setField={() => {}}
        run={() => {}}
        setBaseline={() => {}}
      />,
    );
    expect(html).toContain("<textarea");
    expect(html).toContain('aria-label="预测期 FCFF 序列"');
    expect(html).not.toMatch(/<select[^>]*>\s*<\/select>/);
    expect(html).toContain("120; 180; 240");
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
});
