// WP-2A：blth-dcf 工作台组件测试。
// node 环境（无 jsdom）：用 renderToStaticMarkup 断言可访问标记与审计数据，
// 交互（tabs 键盘轮转）由共享组件 tests/playground/components.test.tsx 覆盖。
// 组件不得含公式：这里同时断言审计数值与引擎直算逐位一致（adapter 零重算）。

import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BlthAuditView, contributionEvidence, default as BlthWorkbench } from "@/components/models/blth/BlthWorkbench";
import { computeBlthDcf } from "@/lib/engine/models/blth-dcf/compute";
import { BLTH_DEFAULTS } from "@/lib/engine/models/blth-dcf/defaults";
import { getModel } from "@/lib/engine/registry";
import type { ModelMeta } from "@/lib/engine/types";

const model = (() => {
  const m = getModel("blth-dcf")!;
  const meta: ModelMeta = {
    id: m.id, name: m.name, currency: m.currency, description: m.description,
    inputs: m.inputs, outputs: m.outputs, version: m.version,
    inputSchemaVersion: m.inputSchemaVersion, outputSchemaVersion: m.outputSchemaVersion,
  };
  return meta;
})();

const VERSION = {
  skillVersion: "0.1.0",
  engineVersion: "1.0.0",
  inputSchemaVersion: "1.0.0",
  outputSchemaVersion: "1.0.0",
  sourceModelVersion: "BLTH Excel baseline v6.38",
  releaseDigest: "sha256:" + "b".repeat(64),
};

const result = computeBlthDcf({ ...BLTH_DEFAULTS });

function render(element: ReactElement): string {
  return renderToStaticMarkup(element);
}

describe("BlthAuditView（共享 shell 审计报告）", () => {
  const html = render(<BlthAuditView result={result} model={model} version={VERSION} />);

  it("摘要页展示黄金估值与版本元组、币种、单位", () => {
    expect(html).toContain("57.212");
    expect(html).toContain("229.56"); // EV
    expect(html).toContain("CNY/share");
    expect(html).toContain("1.0.0");
    expect(html).toContain("BLTH Excel baseline v6.38");
    expect(html).toContain("审计报告");
  });

  it("ARIA tabs：四个审计视图、命名 tablist、仅首面板可见", () => {
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="百利天恒审计视图"');
    for (const label of ["摘要", "校验与警告", "五适应症贡献", "来源与限制"]) {
      expect(html).toContain(label);
    }
    expect((html.match(/aria-selected="false"/g) ?? []).length).toBe(3);
    expect(html).toContain('role="tabpanel"');
  });

  it("审计摘要数值与引擎直算逐位一致（组件零重算）", () => {
    expect(html).toContain(result.outputs.equity_value.toFixed(2));
    expect(html).toContain(result.outputs.ev.toFixed(2));
    expect(html).toContain(result.outputs.per_share.toFixed(3));
  });
});

describe("contributionEvidence（五适应症贡献证据）", () => {
  it("恰为 5 条、覆盖五适应症、epistemicStatus 不被改标为 fact", () => {
    const evidence = contributionEvidence(result);
    expect(evidence).toHaveLength(5);
    for (const e of evidence) expect(e.epistemicStatus).toBe("assumption");
    const ids = evidence.map((e) => e.id).sort();
    expect(ids).toEqual([
      "blth-contrib-cn_breast", "blth-contrib-cn_npc", "blth-contrib-cn_nsclc",
      "blth-contrib-us_breast", "blth-contrib-us_nsclc",
    ]);
    expect(evidence.every((e) => e.entityScope === "blth" && e.currency === "CNY")).toBe(true);
  });
});

describe("BlthWorkbench（外壳头部）", () => {
  it("渲染 PlaygroundShell：skill 身份、版本元组与运行状态", () => {
    const html = render(
      <BlthWorkbench model={model} version={VERSION} skillId="equity.blth-dcf" durableRunsEnabled={false} />,
    );
    expect(html).toContain("equity.blth-dcf");
    expect(html).toContain(model.name);
    expect(html).toContain("引擎版本");
    expect(html).toContain("未运行"); // 初始无结果
    expect(html).not.toContain("审计报告"); // 无结果时不渲染审计区
  });
});
