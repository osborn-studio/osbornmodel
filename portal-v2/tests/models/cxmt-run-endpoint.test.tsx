// @vitest-environment jsdom
// 组件级契约：durableRunsEnabled=false（flag 关闭/发布行缺席）时用户 Run
// 使用非 durable compute 端点，恰好一次，成功渲染；绝不请求 /runs。

import { describe, expect, it, vi } from "vitest";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import CxmtWorkbench from "@/components/models/cxmt/CxmtWorkbench";
import { getModel } from "@/lib/engine/registry";
import { initialValues } from "@/lib/models/workbench/logic";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";

const model = getModel("cxmt-double-band")!;
const meta: ModelMeta = {
  id: model.id, name: model.name, currency: model.currency, description: model.description,
  inputs: model.inputs, outputs: model.outputs, version: model.version,
  inputSchemaVersion: model.inputSchemaVersion, outputSchemaVersion: model.outputSchemaVersion,
};
const VERSION = {
  skillVersion: "0.1.0", engineVersion: "1.0.0", inputSchemaVersion: "0.0.0",
  outputSchemaVersion: "0.0.0", sourceModelVersion: "CXMT V7.4", releaseDigest: "",
};
const initialResult = model.compute(initialValues(model.inputs)) as unknown as ComputeResult;
const updatedResult = model.compute({ ...initialValues(model.inputs), cycle_wacc: 0.19 }) as unknown as ComputeResult;

async function mountAndRun(): Promise<{ host: HTMLDivElement; calls: { url: string; init: RequestInit }[] }> {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return {
      ok: true,
      json: async () => ({ result: updatedResult, modelVersion: null }),
    } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <StrictMode>
        <CxmtWorkbench
          model={meta}
          version={VERSION}
          skillId="equity.cxmt-double-band"
          initialResult={initialResult}
          durableRunsEnabled={false}
        />
      </StrictMode>,
    );
  });
  // 挂载零 fetch。
  expect(calls).toHaveLength(0);
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("重算"));
  expect(button).toBeDefined();
  await act(async () => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await act(async () => {});
  return { host, calls };
}

describe("预发布用户 Run — 非 durable compute 端点恰好一次", () => {
  it("点击重算 → 恰好一次 POST /api/models/cxmt-double-band/compute，成功渲染新结果", async () => {
    const { host, calls } = await mountAndRun();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("/api/models/cxmt-double-band/compute");
    expect((calls[0].init.method as string) ?? "GET").toBe("POST");
    // 绝不请求 durable runs 端点。
    expect(calls.some((c) => c.url.includes("/runs"))).toBe(false);
    // 成功渲染更新后的周期路径每股值（0.19 WACC 的活值）。
    expect(host.innerHTML).toContain(updatedResult.outputs.cyclePerShare.toFixed(3));
  });
});
