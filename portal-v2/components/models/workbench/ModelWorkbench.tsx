"use client";

// 瘦编排器：从 components/ModelWorkbench.tsx 的默认导出主体逐字迁移状态/计算逻辑，
// 渲染改为组合 WorkbenchForm（输入半区）+ WorkbenchViz（结果半区）。旧页面专属头部已移除，
// chrome 交由 ModelShell 负责（见 app/models/[modelId]/page.tsx）。

import { useMemo, useState, type ReactNode } from "react";
import type { ComputeResult, InputField, ModelMeta } from "@/lib/engine/types";
import { isTextFieldType } from "@/lib/engine/text-fields";
import { initialValues, type Vals } from "@/lib/models/workbench/logic";
import { WorkbenchForm } from "./WorkbenchForm";
import { WorkbenchViz } from "./WorkbenchViz";
import Link from "next/link";

/**
 * 稳定初始化模式（WP-23 第三轮修复，reviewer blocker E）：
 * 初始结果由服务端预算并经 `initialResult` 注入 state 初始化——挂载不发起任何
 * fetch / compute / durable run，effect 不存在，Strict Mode 双挂载不可能双跑或
 * 双持久化。重算只经用户显式「重算」事件（run）；durable run 也只在用户显式
 * 事件时创建。本组件由父级以 key={model.id} 挂载，模型切换即重挂载。
 */
export default function ModelWorkbench({ model, initialResult = null, durableRunsEnabled = false, renderAudit, onResult }: {
  model: ModelMeta;
  /** 服务端以发布默认向量预算的初始结果（页面注入；null 时初始无结果）。 */
  initialResult?: ComputeResult | null;
  durableRunsEnabled?: boolean;
  renderAudit?: (result: ComputeResult | null) => ReactNode;
  onResult?: (result: ComputeResult | null) => void;
}) {
  const [vals, setVals] = useState<Vals>(() => initialValues(model.inputs));
  const [result, setResult] = useState<ComputeResult | null>(initialResult);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [series, setSeries] = useState<string>(() =>
    initialResult?.cashflowSeries?.length ? initialResult.cashflowSeries[initialResult.cashflowSeries.length - 1].key : "",
  );
  // 基准对比:把某一次的 outputs 钉为基准,仅存于组件状态(无 API / 无持久化)
  const [baseline, setBaseline] = useState<Record<string, number> | null>(null);
  const [savedRun, setSavedRun] = useState<{ id: string; version: string } | null>(null);

  const groups = useMemo(() => {
    const map = new Map<string, InputField[]>();
    for (const f of model.inputs) {
      if (!map.has(f.group)) map.set(f.group, []);
      map.get(f.group)!.push(f);
    }
    return [...map.entries()];
  }, [model.inputs]);

  async function run(current: Vals) {
    // 仅由用户显式「重算」事件触发（挂载不发起计算/durable run）。
    setLoading(true);
    setError("");
    try {
      const endpoint = durableRunsEnabled
        ? `/api/models/${model.id}/runs`
        : `/api/models/${model.id}/compute`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputs: current,
          // WP-23 复审修复：workbench 发起的 durable run 显式提交运行上下文
          // （entityId/currency/unit），服务端同时兜底补齐（lib/runs/model-skill）。
          ...(durableRunsEnabled ? {
            idempotencyKey: `run:${crypto.randomUUID()}`,
            context: { entityId: model.id, currency: model.currency, unit: `${model.currency}/share` },
          } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.details ? data.details.join("；") : data.error || "计算失败");
        return;
      }
      setResult(data.result as ComputeResult);
      // 稳定初始化模式：结果回调在异步事件处理器中触发（不在 effect/render 中 setState），
      // 供外壳头部（runStatus）跟踪运行状态（WP-23 复审修复）。
      onResult?.(data.result as ComputeResult);
      setSavedRun(data.runId ? { id: data.runId as string, version: data.modelVersion as string } : null);
      if (!series && data.result.cashflowSeries?.length) {
        setSeries(data.result.cashflowSeries[data.result.cashflowSeries.length - 1].key);
      }
    } catch {
      setError("网络错误");
    } finally {
      setLoading(false);
    }
  }

  function visible(f: InputField): boolean {
    if (!f.dependsOn) return true;
    return String(vals[f.dependsOn]) === f.dependsValue;
  }

  function setField(f: InputField, raw: string) {
    setVals((prev) => {
      let val: number | string = raw;
      if (f.type === "percent") val = raw === "" ? 0 : parseFloat(raw) / 100;
      else if (f.type !== "date" && f.type !== "select" && !isTextFieldType(f.type)) val = raw === "" ? 0 : parseFloat(raw);
      return { ...prev, [f.key]: val };
    });
  }

  return (
    <div>
      {savedRun && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#cfe4d8] bg-[#f2faf5] px-3 py-2 text-[12px] text-[#276342]">
          <span>已安全保存运行记录 · v{savedRun.version}</span>
          <Link href={`/history/runs/${savedRun.id}`} className="font-semibold underline underline-offset-2">
            查看证据与重放
          </Link>
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[340px_1fr] items-start">
      <WorkbenchForm
        vals={vals}
        groups={groups}
        baseline={baseline}
        loading={loading}
        result={result}
        visible={visible}
        setField={setField}
        run={run}
        setBaseline={setBaseline}
      />
      <WorkbenchViz
        model={model}
        result={result}
        error={error}
        baseline={baseline}
        series={series}
        setSeries={setSeries}
      />
      </div>
      {renderAudit ? renderAudit(result) : null}
    </div>
  );
}
