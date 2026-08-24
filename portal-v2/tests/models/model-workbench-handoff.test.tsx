// @vitest-environment jsdom
// WP-2E 组件契约：ModelWorkbench 读取 parentWorkflowRunId/workflowChildRunId
// query 参数；仅在 durable 且成对 canonical 时提交；compute-only 或畸形链接
// 一律不提交；显示小型工作流链接状态条。

import { beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ModelWorkbench from "@/components/models/workbench/ModelWorkbench";
import { getModel } from "@/lib/engine/registry";
import { initialValues } from "@/lib/models/workbench/logic";
import type { ComputeResult, ModelMeta } from "@/lib/engine/types";

const model = getModel("valuation-model-core")!;
const meta: ModelMeta = {
  id: model.id, name: model.name, currency: model.currency, description: model.description,
  inputs: model.inputs, outputs: model.outputs, version: model.version,
  inputSchemaVersion: model.inputSchemaVersion, outputSchemaVersion: model.outputSchemaVersion,
};
const initialResult = model.compute(initialValues(model.inputs)) as unknown as ComputeResult;
const PARENT = "30000000-0000-4000-8000-00000000000a";
const CHILD = "30000000-0000-4000-8000-00000000000b";

let searchParams: URLSearchParams;

vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParams,
}));

async function mountAndRun(durable: boolean): Promise<{ host: HTMLDivElement; bodies: string[] }> {
  const bodies: string[] = [];
  const fetchMock = vi.fn(async (_url: string | URL, init?: RequestInit) => {
    bodies.push(String(init?.body ?? ""));
    return { ok: true, json: async () => ({ result: initialResult }) } as unknown as Response;
  });
  vi.stubGlobal("fetch", fetchMock as unknown as typeof fetch);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  await act(async () => {
    root.render(
      <StrictMode>
        <ModelWorkbench model={meta} initialResult={initialResult} durableRunsEnabled={durable} />
      </StrictMode>,
    );
  });
  const button = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("重算"));
  expect(button).toBeDefined();
  await act(async () => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await act(async () => {});
  return { host, bodies };
}

beforeEach(() => {
  document.body.innerHTML = "";
  searchParams = new URLSearchParams();
});

describe("ModelWorkbench — Buffett handoff query 参数", () => {
  it("成对 canonical：durable POST 携带两个 handoff 字段并显示关联状态条", async () => {
    searchParams = new URLSearchParams({ parentWorkflowRunId: PARENT, workflowChildRunId: CHILD });
    const { host, bodies } = await mountAndRun(true);
    expect(bodies).toHaveLength(1);
    const body = JSON.parse(bodies[0]);
    expect(body.parentWorkflowRunId).toBe(PARENT);
    expect(body.workflowChildRunId).toBe(CHILD);
    expect(body.context).not.toHaveProperty("parentWorkflowRunId");
    expect(host.textContent).toMatch(/已关联 Buffett 工作流子运行/);
    expect(host.textContent).not.toMatch(/无效/);
  });

  it("compute-only：即使链接 canonical 也不提交 handoff 字段", async () => {
    searchParams = new URLSearchParams({ parentWorkflowRunId: PARENT, workflowChildRunId: CHILD });
    const { bodies } = await mountAndRun(false);
    expect(bodies).toHaveLength(1);
    const body = JSON.parse(bodies[0]);
    expect(body).not.toHaveProperty("parentWorkflowRunId");
    expect(body).not.toHaveProperty("workflowChildRunId");
  });

  it("畸形链接（缺一 / 大写 / 非 UUID）：不提交并显示无效状态条", async () => {
    for (const params of [
      { parentWorkflowRunId: PARENT } as Record<string, string>,
      { workflowChildRunId: CHILD },
      { parentWorkflowRunId: PARENT.toUpperCase(), workflowChildRunId: CHILD },
      { parentWorkflowRunId: "not-a-uuid", workflowChildRunId: CHILD },
    ]) {
      searchParams = new URLSearchParams(params);
      const { host, bodies } = await mountAndRun(true);
      expect(bodies).toHaveLength(1);
      const body = JSON.parse(bodies[0]);
      expect(body).not.toHaveProperty("parentWorkflowRunId");
      expect(body).not.toHaveProperty("workflowChildRunId");
      expect(host.textContent).toMatch(/工作流链接参数无效/);
      document.body.innerHTML = "";
    }
  });

  it("无 query 参数：不提交任何 handoff 字段、不显示状态条（旧行为不变）", async () => {
    const { host, bodies } = await mountAndRun(true);
    const body = JSON.parse(bodies[0]);
    expect(body).not.toHaveProperty("parentWorkflowRunId");
    expect(body).not.toHaveProperty("workflowChildRunId");
    expect(host.textContent).not.toMatch(/工作流/);
  });
});
