// @vitest-environment jsdom
// 独立复审 blocker（挂载不变量）：真实 client 挂载（jsdom + createRoot + act +
// React StrictMode）验证 generic ModelWorkbench 与 CoreWorkbench：
//  - 服务端预算的 initialResult 注入下，StrictMode 双挂载 settle 后零 fetch /
//    零 durable-run 创建 / 结果即渲染（不依赖 renderToStaticMarkup——它不执行
//    effect，无法证明挂载路径无副作用）；
//  - 一次显式「重算」点击 → 恰一次 fetch（durable 模式恰一次 POST /runs），
//    StrictMode 也不产生双跑，结果被更新。
// 不添加 timers/queueMicrotask/effect 驱动初始化，无 eslint 抑制。

import { describe, expect, it, vi } from "vitest";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ModelWorkbench from "@/components/models/workbench/ModelWorkbench";
import CoreWorkbenchDefault from "@/components/models/valuation-model-core/CoreWorkbench";
import CxmtWorkbenchDefault from "@/components/models/cxmt/CxmtWorkbench";
import { getModel } from "@/lib/engine/registry";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";
import { DC_DEFAULTS } from "@/lib/engine/models/dc-idc/defaults";
import {
  VALUATION_MODEL_CORE_DEFAULTS,
} from "@/lib/engine/models/valuation-model-core";
import { getActiveRelease } from "@/lib/engine/versions";

function toMeta(id: string): ModelMeta {
  const m = getModel(id)!;
  return {
    id: m.id, name: m.name, currency: m.currency, description: m.description,
    inputs: m.inputs, outputs: m.outputs, version: m.version,
    inputSchemaVersion: m.inputSchemaVersion, outputSchemaVersion: m.outputSchemaVersion,
  };
}

/** StrictMode 挂载：返回宿主与 root（调用方负责 unmount）。 */
async function mountStrict(element: React.ReactElement): Promise<{ host: HTMLDivElement; root: Root }> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(<StrictMode>{element}</StrictMode>);
  });
  return { host, root };
}

async function unmount(root: Root, host: HTMLDivElement) {
  await act(async () => {
    root.unmount();
  });
  host.remove();
}

function clickRun(host: HTMLDivElement) {
  const run = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("重算"))!;
  expect(run).toBeDefined();
  run.click();
}

describe("generic ModelWorkbench（StrictMode 真实挂载）— dc-idc", () => {
  const model = toMeta("dc-idc");
  const initialResult = getModel("dc-idc")!.compute({ ...DC_DEFAULTS }) as unknown as ComputeResult;
  const updatedResult = getModel("dc-idc")!.compute({ ...DC_DEFAULTS, pue: 1.25 }) as unknown as ComputeResult;

  it("服务端 initialResult 注入：StrictMode settle 后零 fetch、零 durable-run 创建、初始结果即渲染", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
    try {
      const { host, root } = await mountStrict(
        <ModelWorkbench model={model} initialResult={initialResult} durableRunsEnabled={true} />,
      );
      // StrictMode 双挂载后 effects settle：挂载路径零网络（compute 与 durable 均无）。
      await act(async () => {});
      expect(fetchMock).not.toHaveBeenCalled();
      // 初始结果直接渲染（数值来自注入 prop，非任何挂载期计算）。
      expect(host.innerHTML).toContain(initialResult.outputs.moic.toFixed(2));
      // 无 durable run 横幅（未创建运行记录）。
      expect(host.innerHTML).not.toContain("已安全保存运行记录");
      await unmount(root, host);
      // 卸载后仍零 fetch（证明没有任何延迟/异步挂载副作用）。
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("一次显式「重算」→ 恰一次 durable POST /runs（StrictMode 不双跑），结果更新并出现运行记录", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      new Response(JSON.stringify({ result: updatedResult, runId: "run-strictmode-1", modelVersion: "0.9.0" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
    try {
      const { host, root } = await mountStrict(
        <ModelWorkbench model={model} initialResult={initialResult} durableRunsEnabled={true} />,
      );
      expect(fetchMock).not.toHaveBeenCalled();
      await act(async () => {
        clickRun(host);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("/api/models/dc-idc/runs");
      expect(init.method).toBe("POST");
      expect(String(init.body)).toContain("idempotencyKey");
      // settle 后仍恰一次（StrictMode 双挂载不产生第二次调用）。
      await act(async () => {});
      expect(fetchMock).toHaveBeenCalledTimes(1);
      // 结果被更新为响应中的新 outputs，且 durable run 横幅出现。
      expect(host.innerHTML).toContain("已安全保存运行记录");
      expect(host.innerHTML).toContain(updatedResult.outputs.moic.toFixed(2));
      await unmount(root, host);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("CoreWorkbench（StrictMode 真实挂载）— valuation-model-core", () => {
  const model = toMeta("valuation-model-core");
  const release = getActiveRelease("valuation-model-core")!;
  const VERSION = {
    skillVersion: "0.1.0",
    engineVersion: release.version,
    inputSchemaVersion: release.inputSchemaVersion,
    outputSchemaVersion: release.outputSchemaVersion,
    sourceModelVersion: "valuation_model.xlsx",
    releaseDigest: "sha256:" + "c".repeat(64),
  };
  const initialResult = getModel("valuation-model-core")!.compute({ ...VALUATION_MODEL_CORE_DEFAULTS }) as unknown as ComputeResult;
  const updatedResult = getModel("valuation-model-core")!.compute({ ...VALUATION_MODEL_CORE_DEFAULTS, wacc: 0.09 }) as unknown as ComputeResult;

  it("服务端 initialResult 注入：StrictMode settle 后零 fetch、零 durable-run 创建、审计即渲染", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
    try {
      const { host, root } = await mountStrict(
        <CoreWorkbenchDefault
          model={model}
          version={VERSION}
          skillId="equity.valuation-model-core"
          initialResult={initialResult}
          durableRunsEnabled={true}
        />,
      );
      await act(async () => {});
      expect(fetchMock).not.toHaveBeenCalled();
      expect(host.innerHTML).toContain("审计报告");
      expect(host.innerHTML).toContain(initialResult.outputs.perShare.toFixed(3));
      expect(host.innerHTML).not.toContain("未运行"); // 头部 runStatus = succeeded
      expect(host.innerHTML).not.toContain("已安全保存运行记录");
      await unmount(root, host);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("一次显式「重算」→ 恰一次 durable POST /runs，StrictMode 不双跑，结果更新", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ result: updatedResult, runId: "run-strictmode-2", modelVersion: "0.10.0" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
    try {
      const { host, root } = await mountStrict(
        <CoreWorkbenchDefault
          model={model}
          version={VERSION}
          skillId="equity.valuation-model-core"
          initialResult={initialResult}
          durableRunsEnabled={true}
        />,
      );
      expect(fetchMock).not.toHaveBeenCalled();
      await act(async () => {
        clickRun(host);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("/api/models/valuation-model-core/runs");
      expect(init.method).toBe("POST");
      await act(async () => {});
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(host.innerHTML).toContain("已安全保存运行记录");
      expect(host.innerHTML).toContain(updatedResult.outputs.perShare.toFixed(3));
      await unmount(root, host);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// WP-27：CxmtWorkbench 挂载不变量扩展——双路径独立可见、有序区间、
// 源警告与 provenance 渲染，且不把陈旧锚点当当前输出展示。
describe("CxmtWorkbench（StrictMode 真实挂载）— cxmt-double-band", () => {
  const model = toMeta("cxmt-double-band");
  // 预发布集成：发布行未登记，版本元组引擎位以引擎常量展示（仅显示）。
  const VERSION = {
    skillVersion: "0.1.0",
    engineVersion: "1.0.0",
    inputSchemaVersion: "0.0.0",
    outputSchemaVersion: "0.0.0",
    sourceModelVersion: "CXMT V7.4",
    releaseDigest: "",
  };
  const initialResult = getModel("cxmt-double-band")!
    .compute(initialValuesOf(getModel("cxmt-double-band")!)) as unknown as ComputeResult;
  const updatedResult = getModel("cxmt-double-band")!
    .compute(initialValuesOf(getModel("cxmt-double-band")!, { cycle_wacc: 0.19 })) as unknown as ComputeResult;

  it("服务端 initialResult 注入：StrictMode settle 后零 fetch、双路径/区间/源警告/provenance 即渲染", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
    try {
      const { host, root } = await mountStrict(
        <CxmtWorkbenchDefault
          model={model}
          version={VERSION}
          skillId="equity.cxmt-double-band"
          initialResult={initialResult}
          durableRunsEnabled={true}
        />,
      );
      await act(async () => {});
      expect(fetchMock).not.toHaveBeenCalled();
      // 两条独立路径分别可见（各自的估值卡）。
      expect(host.innerHTML).toContain("周期路径（DCF_Valuation）");
      expect(host.innerHTML).toContain("范式路径（Paradigm_Band）");
      // 有序区间（ordered-envelope-v1）与两端锚点。
      expect(host.innerHTML).toContain("ordered-envelope-v1");
      expect(host.innerHTML).toContain(initialResult.outputs.cyclePerShare.toFixed(3));
      expect(host.innerHTML).toContain(initialResult.outputs.paradigmPerShare.toFixed(3));
      // 源警告（非阻断）与 provenance 校验和可见。
      expect(host.innerHTML).toContain("源警告");
      expect(host.innerHTML).toContain("source.cxmt_main_bs_balance");
      expect(host.innerHTML).toContain("56077620224279fb9e398368f5253401cc02de07e866ec259a9603317230968f");
      expect(host.innerHTML).toContain("不构成投资建议");
      // 陈旧锚点绝不作为当前输出：所有 data-stat 数值卡都不等于陈旧锚点。
      const statValues = [...host.querySelectorAll<HTMLElement>("[data-stat]")].map((el) => el.textContent ?? "");
      for (const stale of ["16.300", "24.010", "33.160", "16.30", "24.01", "33.16"]) {
        expect(statValues.some((v) => v.includes(stale))).toBe(false);
      }
      expect(host.innerHTML).not.toContain("已安全保存运行记录");
      await unmount(root, host);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("一次显式「重算」→ 恰一次请求（durable POST /runs），StrictMode 不双跑，结果更新", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ result: updatedResult, runId: "run-strictmode-cxmt", modelVersion: "1.0.0" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
    try {
      const { host, root } = await mountStrict(
        <CxmtWorkbenchDefault
          model={model}
          version={VERSION}
          skillId="equity.cxmt-double-band"
          initialResult={initialResult}
          durableRunsEnabled={true}
        />,
      );
      expect(fetchMock).not.toHaveBeenCalled();
      await act(async () => {
        clickRun(host);
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("/api/models/cxmt-double-band/runs");
      expect(init.method).toBe("POST");
      await act(async () => {});
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(host.innerHTML).toContain("已安全保存运行记录");
      expect(host.innerHTML).toContain(updatedResult.outputs.cyclePerShare.toFixed(3));
      await unmount(root, host);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/** WP-27：由模型字段声明构造默认输入向量（可选覆盖若干扁平 key）。 */
function initialValuesOf(
  model: NonNullable<ReturnType<typeof getModel>>,
  overrides: Record<string, number | string> = {},
): Record<string, number | string> {
  const vals: Record<string, number | string> = {};
  for (const f of model.inputs) vals[f.key] = f.default;
  return { ...vals, ...overrides };
}
