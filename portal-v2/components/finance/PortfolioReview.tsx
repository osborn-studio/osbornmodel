"use client";
import { FinanceReviewNotice } from "@/components/finance/FinanceReviewNotice";
import { useEffect, useRef, useState } from "react";
import { parseJSON, sampleInput, calculate, MAX_BYTES, type ReviewInput, type ReviewOutput, type ReviewSkill } from "@/lib/finance-kernels/portfolio-review";
import PortfolioReviewResults from "./PortfolioReviewResults";
import type { TrialRun } from "@/lib/playground/trial-contract";
import {asUpload,parseCSV,inputCSV,type CSVCollection} from '@/lib/finance-kernels/portfolio-review/csv';
type Saved = { runId: string; input: ReviewInput; output: ReviewOutput; trial: TrialRun; replayResult: string };
const titles = {"equity.transaction-comps":"可比交易","finance.portfolio-diagnosis":"持仓诊断","finance.investment-review":"投资复盘"};
const control = "rounded border border-[var(--border)] p-2 text-sm";
export default function PortfolioReview({ allowedSkills }: { allowedSkills: ReviewSkill[] }) {
  return allowedSkills.length ? <Workbench allowedSkills={allowedSkills}/> : null;
}
function Workbench({ allowedSkills }: { allowedSkills: ReviewSkill[] }) {
  const [selectedSkill, setSkill] = useState<ReviewSkill>(allowedSkills[0]);
  const skill = allowedSkills.includes(selectedSkill) ? selectedSkill : allowedSkills[0];
  const endpoint = '/api/finance/' + skill.split('.')[1];
  const [editor, setEditor] = useState(JSON.stringify(sampleInput, null, 2));
  const [savedBySkill, setSavedBySkill] = useState<Partial<Record<ReviewSkill,Saved>>>({});
  const saved = savedBySkill[skill]??null;
  const [history, setHistory] = useState<{ id: string; createdAt: string }[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [evidence, setEvidence] = useState("");
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  let draft: ReviewInput | null = null, preview: ReviewOutput | null = null, validation = "";
  try {
    if (new TextEncoder().encode(editor).length > MAX_BYTES) throw new Error('JSON exceeds 64 KiB');
    const valid = parseJSON(editor);
    draft = valid; preview = calculate(valid, skill);
  } catch (e) { validation = e instanceof Error ? e.message : "Invalid input"; }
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
      const body = runId ? { action: "replay", runId } : sample ? { action: "sample" } : { action: "run", mode: "upload", input: asUpload(parseJSON(editor)) };
      const fingerprint = JSON.stringify({skill,body});
      if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() };
      open(await (await api({ ...body, idempotencyKey: pending.current!.key })).json());
      pending.current = null; await refresh();
    });
  }
  async function exportRun(format: "html" | "json" | "csv") {
    if (!saved || dirty) return;
    await act(async () => {
      const response = await api({ action: "export", runId: saved.runId, format });
      const url = URL.createObjectURL(await response.blob()), anchor = document.createElement("a");
      anchor.href = url; anchor.download = `portfolio-review-${saved.runId}.${format}`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  return <section id="portfolio-review" aria-label="交易持仓与复盘工作台" className="my-6 min-w-0 break-words rounded-xl border border-[var(--border)] bg-white p-5">
    <h2 className="text-xl font-semibold">估值与交易 / 持仓与复盘 · 共享工作台</h2>
    <FinanceReviewNotice />
    <p className="my-3 text-sm">仅使用合成样例或用户提供的交易、持仓、报价与复盘事实。修改共享 JSON 即时预览；每个模式独立授权并保存。无实时数据，不连接账户，不提供交易或配置建议。旧决策随运行不可变保存；新增事实生成独立复盘记录。</p>
    <div aria-label="能力模式" className="my-3 flex flex-wrap gap-2">{allowedSkills.map(id=><button type="button" aria-pressed={skill===id} disabled={busy} className={control} key={id} onClick={()=>{setSkill(id);setHistory([]);setError('');setEvidence('');}}>{titles[id]}</button>)}</div>
    <p className="my-3 text-sm">{titles[skill]} · {skill} · {dirty ? "未保存预览" : "已保存结果"}</p>
    <div className="flex flex-wrap gap-2">
      <button className={control} disabled={busy} onClick={() => run(true)}>一键运行合成样例</button>
      <button className={control} disabled={busy || !preview} onClick={() => run()}>保存当前运行</button>
      <button className={control} disabled={busy} onClick={() => act(refresh)}>刷新历史</button>
    </div>
    <fieldset disabled={busy} className="mt-4 space-y-3">
    <label className="block text-sm">上传结构化 JSON<input type="file" accept=".json,application/json" className="block my-2 w-full min-w-0" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; void act(async () => { if (file.size > MAX_BYTES) throw new Error('JSON exceeds 64 KiB'); const text = await file.text(); setEditor(JSON.stringify(asUpload(parseJSON(text)),null,2)); }); }} /></label>
    {(['deals','positions','quotes'] as CSVCollection[]).map(collection=><div key={collection} className="flex flex-wrap gap-3">
      <button type="button" className={control} disabled={!draft} onClick={()=>{if(!draft)return;const url=URL.createObjectURL(new Blob([inputCSV(draft,collection)],{type:'text/csv'}));const a=document.createElement('a');a.href=url;a.download=`${collection}-input-template.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>下载 {collection} 输入模板</button>
      <label>上传 {collection} CSV<input aria-label={`${collection} CSV`} type="file" className="block w-full min-w-0" accept=".csv,text/csv" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;void act(async()=>{if(f.size>MAX_BYTES)throw Error('CSV exceeds 64 KiB');setEditor(JSON.stringify(parseCSV(await f.text(),parseJSON(editor),collection),null,2));});}}/></label>
    </div>)}
    <label className="block text-sm" htmlFor="portfolio-review-editor">共享 JSON（64 条交易 / 持仓 / 报价，260 条复盘观察，32 个文档；64 KiB）</label>
    <textarea id="portfolio-review-editor" className={control + ' w-full font-mono'} rows={12} maxLength={65536} value={editor} onChange={e=>setEditor(e.target.value)}/>
    </fieldset>
    {validation && <p role="alert" className="my-3 whitespace-pre-wrap text-sm text-red-700">ERROR · 输入不完整或无效：{validation}</p>}
    {preview && <PortfolioReviewResults output={preview} input={draft!} />}
    {error && <p role="alert" className="my-3 text-red-700">未完成：{error}</p>}
    <p className="my-3 text-sm">{dirty ? "编辑内容未保存；即时预览不能导出，请保存当前运行。" : `已保存 · ${saved.runId} · ${saved.trial.mode} · ${saved.replayResult}`}</p>
    <label className="block my-3 text-sm">反馈说明（关联当前保存运行）<input aria-label="反馈说明" className={control+" block w-full"} maxLength={2000} value={feedback} onChange={e=>setFeedback(e.target.value)}/></label>
    {evidence && <p role="status">反馈证据已保存 · {evidence}</p>}
    <div className="flex flex-wrap gap-2">
      <button className={control} disabled={busy || !saved || dirty || saved.output.status !== "succeeded"} onClick={() => exportRun("html")}>导出 HTML</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => exportRun("json")}>导出 JSON</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => exportRun("csv")}>导出 CSV</button>
      <button className={control} disabled={busy || !saved || dirty || saved.output.status !== "succeeded"} onClick={() => run(false, saved?.runId)}>重放保存基线</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => act(async () => { const data = await (await api({ action: "feedback", runId: saved!.runId, rating: "helpful", comment: feedback })).json(); setEvidence(data.runId + " / " + data.eventId); })}>反馈：有帮助</button>
      <button className={control} disabled={busy || !saved || dirty} onClick={() => act(async () => { const data = await (await api({ action: "feedback", runId: saved!.runId, rating: "not-helpful", comment: feedback })).json(); setEvidence(data.runId + " / " + data.eventId); })}>反馈：需改进</button>
    </div>
    {saved && !dirty && <><p className="mt-3 text-sm">已保存文档预览 · {saved.runId}</p><iframe title="交易持仓复盘 HTML 预览" sandbox="" srcDoc={saved.output.html} className="mt-3 h-[1120px] w-full border" /></>}
    <h3 className="mt-5 font-semibold">本人保留的运行历史</h3>
    {!history.length && <p className="text-sm">暂无保存记录。</p>}
    <ul>{history.map(r => <li key={r.id}><button className="break-all py-2 text-sm underline" disabled={busy} onClick={() => act(async () => open(await (await api(undefined, "?runId=" + r.id)).json()))}>{r.createdAt} · {r.id}</button></li>)}</ul>
  </section>;
}
