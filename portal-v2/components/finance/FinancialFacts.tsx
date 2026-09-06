"use client";
import { FinanceReviewNotice } from "@/components/finance/FinanceReviewNotice";
import { useEffect, useRef, useState } from "react";
import { parseJSON, sampleInput, calculate, MAX_BYTES, type FactInput, type FactOutput, type FactSkill } from "@/lib/finance-kernels/financial-facts";
import FinancialFactResults from "./FinancialFactResults";
import type { TrialRun } from "@/lib/playground/trial-contract";
type Saved = { runId: string; input: FactInput; output: FactOutput; trial: TrialRun; replayResult: string };
const titles = { "finance.data-search": "金融数据搜索", "finance.earnings-interpretation": "财报解读", "finance.operating-analysis": "经营分析" };
const control = "rounded border border-[var(--border)] p-2 text-sm";
export default function FinancialFacts({ allowedSkills }: { allowedSkills: FactSkill[] }) {
  const [selectedSkill, setSkill] = useState<FactSkill>(allowedSkills[0]);
  const skill = allowedSkills.includes(selectedSkill) ? selectedSkill : allowedSkills[0];
  const endpoint = '/api/finance/' + skill.slice(8);
  const [editor, setEditor] = useState(JSON.stringify(sampleInput, null, 2));
  const [savedBySkill, setSavedBySkill] = useState<Partial<Record<FactSkill,Saved>>>({});
  const saved = savedBySkill[skill]??null;
  const [history, setHistory] = useState<{ id: string; createdAt: string }[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [evidence, setEvidence] = useState("");
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  let draft: FactInput | null = null, preview: FactOutput | null = null, validation = "";
  try {
    if (new TextEncoder().encode(editor).length > MAX_BYTES) throw new Error('JSON exceeds 64 KiB');
    const raw = JSON.parse(editor);
    if (raw?.query && typeof raw.query.text === 'string' && raw.query.filters && typeof raw.query.filters === 'object' && !Array.isArray(raw.query.filters) && Object.values(raw.query.filters).every(v=>typeof v==='string')) draft = raw;
    const valid = parseJSON(editor);
    preview = calculate(valid, skill);
  } catch (e) { validation = e instanceof Error ? e.message : "Invalid input"; }
  function editFacts(change: (input: FactInput) => void) {
    if (!draft) return;
    const next = structuredClone(draft); change(next); setEditor(JSON.stringify(next, null, 2));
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
  }, [endpoint]);
  async function act(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "请求失败"); } finally { setBusy(false); }
  }
  const open = (data: Saved) => { setSavedBySkill(v=>({...v,[skill]:data})); setEditor(JSON.stringify(data.input, null, 2)); };
  async function run(sample = false, runId?: string) {
    await act(async () => {
      const body = runId ? { action: "replay", runId } : sample ? { action: "sample" } : { action: "run", mode: "upload", input: parseJSON(editor) };
      const fingerprint = JSON.stringify({skill,body});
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
      anchor.href = url; anchor.download = `financial-facts-${saved.runId}.${format}`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  return <section id="financial-facts" aria-label="金融事实工作台" className="my-6 rounded-xl border border-[var(--border)] bg-white p-5">
    <h2 className="text-xl font-semibold">财报与预测 / 共用金融数据 · 规范化事实工作台</h2>
    <FinanceReviewNotice />
    <p className="my-3 text-sm">仅搜索和计算当前合成样例或用户提供的数据；不连接互联网或实时数据。修改 JSON 即时预览，切换模式共用同一事实集。前期变化仅比较上年同季度或全年；预期缺失时 surprise unavailable。经营驱动是用户提供的金额贡献，不证明因果。</p>
    <div aria-label="能力模式" className="my-3 flex flex-wrap gap-2">{allowedSkills.map(id=><button type="button" aria-pressed={skill===id} disabled={busy} className={control} key={id} onClick={()=>{setSkill(id);setHistory([]);setError('');}}>{titles[id]}</button>)}</div>
    <p className="my-3 text-sm">{titles[skill]} · {skill} · {dirty ? "未保存预览" : "已保存事实"}</p>
    <div className="flex flex-wrap gap-2">
      <button className={control} disabled={busy} onClick={() => run(true)}>一键运行合成样例</button>
      <button className={control} disabled={busy || !preview} onClick={() => run()}>保存事实运行</button>
      <button className={control} disabled={busy} onClick={() => act(refresh)}>刷新历史</button>
    </div>
    <fieldset disabled={busy} className="mt-4 space-y-3">
    {draft && skill === 'finance.data-search' && <div className="grid gap-3 sm:grid-cols-3">
      <label>搜索当前事实<input aria-label="搜索当前事实" className={control + ' block w-full'} maxLength={160} value={draft.query.text} onChange={e=>editFacts(v=>{v.query.text=e.target.value;})}/></label>
      {(['entity','metric','role','currency','unit','period','basis','source_document_id','as_of'] as const).map(key=><label key={key}>{key} 筛选<input aria-label={key+' 筛选'} className={control+' block w-full'} maxLength={160} value={draft.query.filters[key]??''} onChange={e=>editFacts(v=>{if(e.target.value)(v.query.filters as Record<string,string>)[key]=e.target.value;else delete v.query.filters[key];})}/></label>)}
    </div>}
    <label className="block text-sm">上传结构化 JSON<input type="file" accept=".json,application/json" className="block my-2" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; void act(async () => { if (file.size > MAX_BYTES) throw new Error('JSON exceeds 64 KiB'); const text = await file.text(); parseJSON(text); setEditor(text); }); }} /></label>
    <label className="block text-sm" htmlFor="financial-facts-editor">共享事实 JSON（最多 128 条事实、32 个文档、32 个指标 / 驱动；64 KiB）</label>
    <textarea id="financial-facts-editor" className={control + ' w-full font-mono'} rows={12} maxLength={65536} value={editor} onChange={e=>setEditor(e.target.value)}/>
    </fieldset>
    {validation && <p role="alert" className="my-3 whitespace-pre-wrap text-sm text-red-700">ERROR · 输入不完整或无效：{validation}</p>}
    {preview && <FinancialFactResults output={preview} input={draft!} />}
    {error && <p role="alert" className="my-3 text-red-700">未完成：{error}</p>}
    <p className="my-3 text-sm">{dirty ? "编辑内容未保存；即时预览不能导出，请保存事实运行。" : `已保存 · ${saved.runId} · ${saved.trial.mode} · ${saved.replayResult}`}</p>
    <label className="block my-3 text-sm">反馈说明（关联当前保存运行）<input aria-label="反馈说明" className={control+" block w-full"} maxLength={2000} value={feedback} onChange={e=>setFeedback(e.target.value)}/></label>
    {evidence && <p role="status">反馈证据已保存 · {evidence}</p>}
    <div className="flex flex-wrap gap-2">
      <button className={control} disabled={busy || !saved || dirty || saved.output.status !== "succeeded"} onClick={() => exportRun("html")}>导出 HTML</button>
      <button className={control} disabled={busy || !saved || dirty || saved.output.status !== "succeeded"} onClick={() => exportRun("json")}>导出 JSON</button>
      <button className={control} disabled={busy || !saved || dirty || saved.output.status !== "succeeded"} onClick={() => run(false, saved?.runId)}>重放保存基线</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => act(async () => { const data = await (await api({ action: "feedback", runId: saved!.runId, rating: "helpful", comment: feedback })).json(); setEvidence(data.runId + " / " + data.eventId); })}>反馈：有帮助</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => act(async () => { const data = await (await api({ action: "feedback", runId: saved!.runId, rating: "not-helpful", comment: feedback })).json(); setEvidence(data.runId + " / " + data.eventId); })}>反馈：需改进</button>
    </div>
    {saved && <><p className="mt-3 text-sm">已保存文档预览 · {saved.runId}</p><iframe title="金融事实 HTML 预览" sandbox="" srcDoc={saved.output.html} className="mt-3 h-[1120px] w-full border" /></>}
    <h3 className="mt-5 font-semibold">本人保留的运行历史</h3>
    {!history.length && <p className="text-sm">暂无保存记录。</p>}
    <ul>{history.map(r => <li key={r.id}><button className="py-2 text-sm underline" disabled={busy} onClick={() => act(async () => open(await (await api(undefined, "?runId=" + r.id)).json()))}>{r.createdAt} · {r.id}</button></li>)}</ul>
  </section>;
}
