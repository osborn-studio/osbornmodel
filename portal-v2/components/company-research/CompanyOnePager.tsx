"use client";
import { FinanceReviewNotice } from "@/components/finance/FinanceReviewNotice";
import { useEffect, useRef, useState } from "react";
import { InputSchema, sampleInput, type OnePagerInput, type OnePagerOutput } from "@/lib/finance-kernels/company-onepager";
import type { TrialRun } from "@/lib/playground/trial-contract";
type Saved = { runId: string; input: OnePagerInput; output: OnePagerOutput; trial: TrialRun; replayResult: string };
const endpoint = "/api/finance/company-onepager";
const control = "rounded border border-[var(--border)] p-2 text-sm";
export default function CompanyOnePager() {
  const [editor, setEditor] = useState(JSON.stringify(sampleInput, null, 2));
  const [saved, setSaved] = useState<Saved | null>(null);
  const [history, setHistory] = useState<{ id: string; createdAt: string }[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  let facts: OnePagerInput | null = null;
  try { facts = InputSchema.parse(JSON.parse(editor)); } catch { /* Keep invalid JSON editable through the structured editor. */ }
  function editFacts(change: (input: OnePagerInput) => void) {
    if (!facts) return;
    const next = structuredClone(facts); change(next); setEditor(JSON.stringify(next, null, 2));
  }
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
      anchor.href = url; anchor.download = `company-onepager-${saved.runId}.${format}`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  return <section id="company-onepager" aria-label="公司一页纸试用" className="my-6 rounded-xl border border-[var(--border)] bg-white p-5">
    <h2 className="text-xl font-semibold">公司一页纸 · research.company-onepager</h2>
    <FinanceReviewNotice />
    <p className="my-3 text-sm">确定性研究草稿：使用合成样例或结构化用户事实。每行保留来源定位；未提供估值时显示缺口。无联网数据、无交易操作。</p>
    <div className="flex flex-wrap gap-2">
      <button className={control} disabled={busy} onClick={() => run(true)}>一键运行合成样例</button>
      <button className={control} disabled={busy} onClick={() => run()}>保存用户事实并生成</button>
      <button className={control} disabled={busy} onClick={() => act(refresh)}>刷新历史</button>
    </div>
    {facts && <div className="my-4 grid gap-3 sm:grid-cols-2">
      <label>实体名称<input className={control + " block w-full"} value={facts.company.name} onChange={e => editFacts(v => { v.company.name = e.target.value; })} /></label>
      <label>Ticker<input className={control + " block w-full"} value={facts.company.ticker} onChange={e => editFacts(v => { v.company.ticker = e.target.value; })} /></label>
      <label>As-of<input type="date" className={control + " block w-full"} value={facts.as_of} onChange={e => editFacts(v => { v.as_of = e.target.value; })} /></label>
      <label>币种<input className={control + " block w-full"} value={facts.currency} onChange={e => editFacts(v => { v.currency = e.target.value; })} /></label>
      <label>受众<input className={control + " block w-full"} value={facts.audience} onChange={e => editFacts(v => { v.audience = e.target.value; })} /></label>
      {facts.key_metrics.map((m, i) => <label key={i}>{m.label} · {m.observation.unit}<input className={control + " block w-full"} value={m.observation.value} onChange={e => editFacts(v => { const value = e.target.value; v.key_metrics[i].observation.value = value.trim() && Number.isFinite(Number(value)) ? Number(value) : value; })} /><span className="text-xs">输入行 /key_metrics/{i}/observation</span></label>)}
    </div>}
    <label className="mt-4 block text-sm" htmlFor="onepager-facts">结构化用户事实 JSON（实体、as-of、指标、来源、催化剂、风险与缺口）</label>
    <p className="my-2 text-xs">可选原运行引用：在 observation 中添加 reference，包含 runId、path（/outputs/指标名）和 outputHash。服务端核对本人保留运行、哈希与原值；来源说明及单位由用户提供。</p>
    <textarea id="onepager-facts" className={control + " w-full font-mono"} rows={16} maxLength={32768} value={editor} onChange={e => setEditor(e.target.value)} />
    {error && <p role="alert" className="my-3 text-red-700">未完成：{error}</p>}
    <p className="my-3 text-sm">{dirty ? "编辑内容未保存；请保存生成新的草稿。已保存基线保持不变。" : `已保存 · ${saved.runId} · ${saved.trial.mode} · ${saved.replayResult}`}</p>
    <div className="flex gap-2">
      <button className={control} disabled={busy || !saved || dirty} onClick={() => exportRun("html")}>导出 HTML</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => exportRun("json")}>导出 JSON</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => run(false, saved?.runId)}>重放保存基线</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => act(async () => { await api({ action: "feedback", runId: saved!.runId, rating: "helpful" }); })}>反馈：有帮助</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => act(async () => { await api({ action: "feedback", runId: saved!.runId, rating: "not-helpful" }); })}>反馈：需改进</button>
    </div>
    {saved && <><p className="mt-3 text-sm">已保存文档预览 · draft · {saved.runId}</p><iframe title="公司一页纸 HTML 预览" sandbox="" srcDoc={saved.output.html} className="mt-3 h-[1120px] w-full border" /></>}
    <h3 className="mt-5 font-semibold">本人保留的运行历史</h3>
    {!history.length && <p className="text-sm">暂无保存记录。</p>}
    <ul>{history.map(r => <li key={r.id}><button className="py-2 text-sm underline" disabled={busy} onClick={() => act(async () => open(await (await api(undefined, "?runId=" + r.id)).json()))}>{r.createdAt} · {r.id}</button></li>)}</ul>
  </section>;
}
