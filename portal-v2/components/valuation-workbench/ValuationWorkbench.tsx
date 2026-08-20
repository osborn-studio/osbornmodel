"use client";

import { useCallback, useEffect, useState } from "react";
import { PROFILE_CONFIGS, PROFILE_ORDER, initialInputs } from "@/lib/valuation-workbench/config";
import type { ValuationInputs, ValuationProfile, ValuationResult } from "@/lib/valuation-workbench/types";
import { ValuationForm } from "./ValuationForm";
import { ValuationResults } from "./ValuationResults";

export default function ValuationWorkbench() {
  const [profile, setProfile] = useState<ValuationProfile>("cxmt-double-band");
  const [inputs, setInputs] = useState<ValuationInputs>(() => initialInputs("cxmt-double-band"));
  const [result, setResult] = useState<ValuationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const config = PROFILE_CONFIGS[profile];

  const run = useCallback(async (activeProfile: ValuationProfile, activeInputs: ValuationInputs) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/valuation-workbench", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: activeProfile, inputs: activeInputs }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.details ?? data.error ?? "计算失败");
      setResult(data.result as ValuationResult);
    } catch (runError) {
      setResult(null);
      setError(runError instanceof Error ? runError.message : "网络错误");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void run(profile, initialInputs(profile)), 0);
    return () => window.clearTimeout(timer);
  }, [profile, run]);

  function selectProfile(next: ValuationProfile) {
    const nextInputs = initialInputs(next);
    setProfile(next);
    setInputs(nextInputs);
    setResult(null);
  }

  return (
    <div>
      <header className="mb-5 rounded-2xl bg-white p-5" style={{ border: "1px solid var(--border)" }}>
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="num mb-1 text-[10px] font-semibold tracking-[.14em]" style={{ color: "var(--gold)" }}>EVIDENCE → ASSUMPTION → VALUE</p>
            <h1 className="font-display text-2xl font-semibold">可审计估值框架</h1>
            <p className="mt-2 max-w-2xl text-[13px] leading-6" style={{ color: "var(--muted)" }}>同一套审计门控，三条互不串用的计算路径。来源中的提示词只作为资料；方法、币种、校验失败与未决项都会显式保留。</p>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="估值方法">
            {PROFILE_ORDER.map((id) => {
              const active = id === profile;
              return <button key={id} type="button" role="tab" aria-selected={active} onClick={() => selectProfile(id)} className="rounded-[9px] px-3 py-2 text-[12px] font-semibold transition" style={{ color: active ? "#fff" : "var(--navy)", background: active ? "var(--navy)" : "#fff", border: `1px solid ${active ? "var(--navy)" : "var(--border)"}` }}>{PROFILE_CONFIGS[id].label}</button>;
            })}
          </div>
        </div>
        <div className="mt-4 flex items-start gap-3 rounded-xl px-3.5 py-3" style={{ background: "#f7f9fc", border: "1px solid var(--border-soft)" }}>
          <span className="num rounded-md px-2 py-1 text-[10px] font-semibold" style={{ color: "var(--positive)", background: "#eaf6ef" }}>方法隔离</span>
          <p className="text-[12px] leading-5" style={{ color: "var(--muted)" }}><b style={{ color: "var(--ink)" }}>{config.label}</b> · {config.description}</p>
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[340px_1fr]">
        <ValuationForm config={config} inputs={inputs} loading={loading} onChange={(key, value) => setInputs((current) => ({ ...current, [key]: value }))} onRun={() => void run(profile, inputs)} />
        <ValuationResults profile={profile} result={result} error={error} />
      </div>
      <p className="mt-5 text-center text-[11px]" style={{ color: "var(--soft)" }}>仅用于情景分析与模型审计，不构成投资建议或最终投资决策。</p>
    </div>
  );
}
