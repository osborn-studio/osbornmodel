"use client";

// 瘦编排器：从 components/ModelWorkbench.tsx 的默认导出主体逐字迁移状态/计算逻辑，
// 渲染改为组合 WorkbenchForm（输入半区）+ WorkbenchViz（结果半区）。旧页面专属头部已移除，
// chrome 交由 ModelShell 负责（见 app/models/[modelId]/page.tsx）。

import { useEffect, useMemo, useState } from "react";
import type { ComputeResult, InputField, ModelMeta } from "@/lib/engine/types";
import { initialValues, type Vals } from "@/lib/models/workbench/logic";
import { WorkbenchForm } from "./WorkbenchForm";
import { WorkbenchViz } from "./WorkbenchViz";

export default function ModelWorkbench({ model }: { model: ModelMeta }) {
  const [vals, setVals] = useState<Vals>(() => initialValues(model.inputs));
  const [result, setResult] = useState<ComputeResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");
  const [series, setSeries] = useState<string>("");
  // 基准对比:把某一次的 outputs 钉为基准,仅存于组件状态(无 API / 无持久化)
  const [baseline, setBaseline] = useState<Record<string, number> | null>(null);

  const groups = useMemo(() => {
    const map = new Map<string, InputField[]>();
    for (const f of model.inputs) {
      if (!map.has(f.group)) map.set(f.group, []);
      map.get(f.group)!.push(f);
    }
    return [...map.entries()];
  }, [model.inputs]);

  async function run(current: Vals) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/models/${model.id}/compute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inputs: current }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.details ? data.details.join("；") : data.error || "计算失败");
        return;
      }
      setResult(data.result as ComputeResult);
      if (!series && data.result.cashflowSeries?.length) {
        setSeries(data.result.cashflowSeries[data.result.cashflowSeries.length - 1].key);
      }
    } catch {
      setError("网络错误");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setBaseline(null);
    run(initialValues(model.inputs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.id]);

  function visible(f: InputField): boolean {
    if (!f.dependsOn) return true;
    return String(vals[f.dependsOn]) === f.dependsValue;
  }

  function setField(f: InputField, raw: string) {
    setVals((prev) => {
      let val: number | string = raw;
      if (f.type === "percent") val = raw === "" ? 0 : parseFloat(raw) / 100;
      else if (f.type !== "date" && f.type !== "select") val = raw === "" ? 0 : parseFloat(raw);
      return { ...prev, [f.key]: val };
    });
  }

  return (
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
  );
}
