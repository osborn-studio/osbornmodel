"use client";
import { FinanceReviewNotice } from "@/components/finance/FinanceReviewNotice";
import { useEffect, useRef, useState } from "react";
import { InputSchema, sampleInput, calculate, MAX_BYTES, type ForecastInput, type ForecastOutput } from "@/lib/finance-kernels/three-statement";
import ForecastResults from "./ForecastResults";
import type { TrialRun } from "@/lib/playground/trial-contract";
type Saved = { runId: string; input: ForecastInput; output: ForecastOutput; trial: TrialRun; replayResult: string };
const endpoint = "/api/finance/three-statement";
const control = "rounded border border-[var(--border)] p-2 text-sm";
export default function ThreeStatement() {
  const [editor, setEditor] = useState(JSON.stringify(sampleInput, null, 2));
  const [saved, setSaved] = useState<Saved | null>(null);
  const [history, setHistory] = useState<{ id: string; createdAt: string }[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  let draft: ForecastInput | null = null, preview: ForecastOutput | null = null, validation = "";
  try {
    const raw = JSON.parse(editor);
    // Keep invalid values editable; only require the form containers to exist.
    if (raw && typeof raw === "object" && raw.company && typeof raw.company === "object" && !Array.isArray(raw.company) && raw.actual && typeof raw.actual === "object" && !Array.isArray(raw.actual) && Array.isArray(raw.forecasts) && raw.forecasts.every((v: unknown) => v && typeof v === "object")) draft = raw;
    preview = calculate(InputSchema.parse(raw));
  } catch (e) { validation = e instanceof Error ? e.message : "Invalid input"; }
  function editFacts(change: (input: ForecastInput) => void) {
    if (!draft) return;
    const next = structuredClone(draft); change(next); setEditor(JSON.stringify(next, null, 2));
  }
  const shown = (value: unknown) => typeof value === "string" || typeof value === "number" ? value : "";
  const numeric = (value: string) => value.trim() ? Number(value) : null;
  const dirty = !saved || editor !== JSON.stringify(saved.input, null, 2);
  async function api(body?: object, query = "") {
    const response = await fetch(endpoint + query, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
    if (!response.ok) { const data = await response.json(); throw new Error(data.error || "请求失败"); }
    return response;
  }
  async function refresh() { setHistory((await (await api()).json()).runs); }
  useEffect(() => {
    let active = true;
    fetch(endpoint, { cache: "no-store" }).then(async response => {
      const data = await response.json(); if (!response.ok) throw new Error(data.error);
      if (active) setHistory(data.runs);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, []);
  async function act(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "请求失败"); } finally { setBusy(false); }
  }
  const open = (data: Saved) => { setSaved(data); setEditor(JSON.stringify(data.input, null, 2)); };
  async function run(sample = false, runId?: string) {
    await act(async () => {
      const body = runId ? { action: "replay", runId } : sample ? { action: "sample" } : { action: "run", mode: "upload", input: InputSchema.parse(JSON.parse(editor)) };
      const fingerprint = JSON.stringify(body);
      if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() };
      open(await (await api({ ...body, idempotencyKey: pending.current!.key })).json());
      pending.current = null; await refresh();
    });
  }
  async function exportRun(format: "html" | "json") {
    if (!saved || dirty) return;
    await act(async () => {
      const response = await api({ action: "export", runId: saved.runId, format });
      const url = URL.createObjectURL(await response.blob()), anchor = document.createElement("a");
      anchor.href = url; anchor.download = `three-statement-${saved.runId}.${format}`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  return <section id="three-statement" aria-label="三表预测试用" className="my-6 rounded-xl border border-[var(--border)] bg-white p-5">
    <h2 className="text-xl font-semibold">三表预测 · finance.three-statement-forecast</h2>
    <FinanceReviewNotice />
    <p className="my-3 text-sm">填写期初实际余额和逐年驱动，即时重算三张报表。币种支持 USD、USDm（百万）、USDbn（十亿）等明确尺度；每期须有来源。最多 10 个预测期，JSON 上限 32 KiB。场景是标签，切换标签不会自动更改驱动。</p>
    <p className="my-3 text-sm">负现金表示资金缺口，不自动融资。固定内核未建模利息费用。无联网数据、投资建议或交易操作；仅已保存且检查 OK 的运行可导出 HTML / JSON。</p>
    <div className="flex flex-wrap gap-2">
      <button className={control} disabled={busy} onClick={() => run(true)}>一键运行合成样例</button>
      <button className={control} disabled={busy || !preview || preview.status !== "succeeded"} onClick={() => run()}>保存预测运行</button>
      <button className={control} disabled={busy} onClick={() => act(refresh)}>刷新历史</button>
    </div>
    <fieldset disabled={busy} className="mt-4">
    {draft && <>
      <div className="grid gap-3 sm:grid-cols-3">
      <label>实体名称<input className={control + " block w-full"} value={shown(draft.company.name)} onChange={e => editFacts(v => { v.company.name = e.target.value; })} /></label>
      <label>Ticker<input className={control + " block w-full"} value={shown(draft.company.ticker)} onChange={e => editFacts(v => { v.company.ticker = e.target.value; })} /></label>
      <label>币种 / 尺度<input className={control + " block w-full"} value={shown(draft.currency)} onChange={e => editFacts(v => { v.currency = e.target.value; })} /></label>
      <label>场景<select className={control + " block w-full"} value={shown(draft.scenario)} onChange={e => editFacts(v => { v.scenario = e.target.value as ForecastInput["scenario"]; })}><option value="base">base 基准</option><option value="bear">bear 压力</option><option value="bull">bull 乐观</option></select></label>
      </div>
      <h3 className="mt-5 font-semibold">期初实际余额（A）</h3>
      <div className="grid gap-3 sm:grid-cols-3">
      {Object.keys(sampleInput.actual).map(field => <label key={field}>{field}<input aria-label={"actual." + field} className={control + " block w-full"} type={field === "period" || field === "source_document_ids" ? "text" : "number"} step="any" value={field === "source_document_ids" ? (Array.isArray(draft.actual.source_document_ids) ? draft.actual.source_document_ids.join(", ") : "") : shown(draft.actual[field as keyof typeof draft.actual])} onChange={e => editFacts(v => { (v.actual as unknown as Record<string, unknown>)[field] = field === "source_document_ids" ? e.target.value.split(",").map(s => s.trim()) : field === "period" ? e.target.value : numeric(e.target.value); })} /></label>)}
      </div>
      <h3 className="mt-5 font-semibold">预测驱动（E） · 比例用小数，周转用天数</h3>
      {draft.forecasts.slice(0, 10).map((driver, index) => <fieldset key={index} className="my-3 rounded border border-[var(--border)] p-3"><legend>{shown(driver.period) || `Forecast ${index + 1}`}</legend><div className="grid gap-3 sm:grid-cols-3">
      {Object.keys(sampleInput.forecasts[0]).map(field => <label key={field}>{field}<input aria-label={`forecasts.${index}.${field}`} className={control + " block w-full"} type={field === "period" || field === "source_document_ids" ? "text" : "number"} step="any" value={field === "source_document_ids" ? (Array.isArray(driver.source_document_ids) ? driver.source_document_ids.join(", ") : "") : shown(driver[field as keyof typeof driver])} onChange={e => editFacts(v => { (v.forecasts[index] as unknown as Record<string, unknown>)[field] = field === "source_document_ids" ? e.target.value.split(",").map(s => s.trim()) : field === "period" ? e.target.value : numeric(e.target.value); })} /></label>)}
      </div></fieldset>)}
    </>}
    <label className="mt-4 block text-sm">上传结构化 JSON<input type="file" accept=".json,application/json" className="block my-2" onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (!file) return; void act(async () => { if (file.size > MAX_BYTES) throw new Error("JSON exceeds 32 KiB"); const text = await file.text(); if (new TextEncoder().encode(text).length > MAX_BYTES) throw new Error("JSON exceeds 32 KiB"); InputSchema.parse(JSON.parse(text)); setEditor(text); }); }} /></label>
    <label className="mt-4 block text-sm" htmlFor="forecast-facts">结构化 JSON（期初、驱动、来源与日期）</label>
    <textarea id="forecast-facts" className={control + " w-full font-mono"} rows={10} maxLength={32768} value={editor} onChange={e => setEditor(e.target.value)} />
    </fieldset>
    {validation && <p role="alert" className="my-3 whitespace-pre-wrap text-sm text-red-700">ERROR · 输入不完整或无效：{validation}</p>}
    {preview && <ForecastResults output={preview} currency={draft!.currency} scenario={draft!.scenario} />}
    {error && <p role="alert" className="my-3 text-red-700">未完成：{error}</p>}
    <p className="my-3 text-sm">{dirty ? "编辑内容未保存；即时预览不能导出，请保存预测运行。" : `已保存 · ${saved.runId} · ${saved.trial.mode} · ${saved.replayResult}`}</p>
    <div className="flex gap-2">
      <button className={control} disabled={busy || !saved || dirty} onClick={() => exportRun("html")}>导出 HTML</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => exportRun("json")}>导出 JSON</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => run(false, saved?.runId)}>重放保存基线</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => act(async () => { await api({ action: "feedback", runId: saved!.runId, rating: "helpful" }); })}>反馈：有帮助</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => act(async () => { await api({ action: "feedback", runId: saved!.runId, rating: "not-helpful" }); })}>反馈：需改进</button>
    </div>
    {saved && <><p className="mt-3 text-sm">已保存文档预览 · {saved.runId}</p><iframe title="三表预测 HTML 预览" sandbox="" srcDoc={saved.output.html} className="mt-3 h-[1120px] w-full border" /></>}
    <h3 className="mt-5 font-semibold">本人保留的运行历史</h3>
    {!history.length && <p className="text-sm">暂无保存记录。</p>}
    <ul>{history.map(r => <li key={r.id}><button className="py-2 text-sm underline" disabled={busy} onClick={() => act(async () => open(await (await api(undefined, "?runId=" + r.id)).json()))}>{r.createdAt} · {r.id}</button></li>)}</ul>
  </section>;
}
