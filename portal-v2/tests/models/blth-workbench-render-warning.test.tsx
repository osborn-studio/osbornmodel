// @vitest-environment jsdom
// 复审修复 Fix-4 回归测试：审计结果向父组件（PlaygroundShell 运行状态）的传播
// 只能经由 effect/event，不得在子组件（ModelWorkbench）渲染期间更新父 state。
// React 对后者会在 console.error 报
// "Cannot update a component ... while rendering a different component"。
// 本文件用真实 client 渲染（jsdom + createRoot + act）捕获该告警：
//  - 正向对照：故意在渲染期 setState 的组件必须触发告警（证明检测有效）；
//  - 回归断言：BlthWorkbench 全程无该告警，且结果到达后头部状态切换为 succeeded。

import { describe, expect, it, vi } from "vitest";
import { useState, act } from "react";
import type { ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import BlthWorkbench from "@/components/models/blth/BlthWorkbench";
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
  engineVersion: "1.1.0",
  inputSchemaVersion: "1.0.0",
  outputSchemaVersion: "1.0.0",
  sourceModelVersion: "BLTH Excel baseline v6.38",
  releaseDigest: "sha256:" + "b".repeat(64),
};

const RENDER_PHASE_WARNING = /Cannot update a component .* while rendering/i;

async function renderCapturingWarnings(element: ReactElement): Promise<{ html: string; warnings: string[] }> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const warnings: string[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    const text = args.map(String).join(" ");
    if (RENDER_PHASE_WARNING.test(text)) warnings.push(text);
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  let root: Root | undefined;
  await act(async () => {
    root = createRoot(host);
    root.render(element);
  });
  const html = host.innerHTML;
  await act(async () => {
    root?.unmount();
  });
  spy.mockRestore();
  host.remove();
  return { html, warnings };
}

describe("Fix-4：审计结果传播不产生渲染期父组件状态更新告警", () => {
  it("正向对照：渲染期 setState 的组件会被本检测捕获（测试有效性）", async () => {
    function Parent() {
      const [, setX] = useState(0);
      return <BadChild onRender={() => setX(1)} />;
    }
    function BadChild({ onRender }: { onRender: () => void }) {
      onRender();
      return <div>bad</div>;
    }
    const { warnings } = await renderCapturingWarnings(<Parent />);
    expect(warnings.length).toBeGreaterThan(0);
  });

  it("BlthWorkbench：结果到达（fetch 返回）后无渲染期告警，头部状态切换为 succeeded", async () => {
    const result = computeBlthDcf({ ...BLTH_DEFAULTS });
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ result, modelVersion: "1.1.0" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
    try {
      const { html, warnings } = await renderCapturingWarnings(
        <BlthWorkbench model={model} version={VERSION} skillId="equity.blth-dcf" durableRunsEnabled={false} />,
      );
      expect(warnings).toEqual([]);
      expect(fetchMock).toHaveBeenCalled();
      // 审计报告已随结果渲染（effect 传播后头部不再停留 idle）。
      expect(html).toContain("审计报告");
      expect(html).not.toContain("未运行");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("compute 失败（错误响应）时同样无渲染期告警", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ code: "WACC_NOT_GREATER_THAN_G", error: "输入校验失败", details: ["wacc: …"] }),
        { status: 422, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
    try {
      const { warnings } = await renderCapturingWarnings(
        <BlthWorkbench model={model} version={VERSION} skillId="equity.blth-dcf" durableRunsEnabled={false} />,
      );
      expect(warnings).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
