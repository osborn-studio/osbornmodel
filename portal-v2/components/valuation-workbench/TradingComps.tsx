"use client";
import { FinanceReviewNotice } from "@/components/finance/FinanceReviewNotice";
import { useState, useEffect, useRef } from "react";
import { calculate, sampleInput, numericFields, MAX_BYTES, RULES, type CompsInput, type CompsOutput } from "@/lib/finance-kernels/trading-comps";
import { inputCSV, parseCSV } from "@/lib/finance-kernels/trading-comps/csv";
import type { TrialRun } from "@/lib/playground/trial-contract";
const endpoint = "/api/finance/trading-comps";
type Saved = { runId: string; input: CompsInput; output: CompsOutput; trial: TrialRun; replayResult: string };
const control = "rounded border border-[var(--border)] bg-white p-2 text-sm";
export default function TradingComps() {
  const [input, setInput] = useState<CompsInput>(structuredClone(sampleInput));
  const [mode, setMode] = useState<"sample" | "upload">("sample");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [history, setHistory] = useState<{ id: string; createdAt: string; status: string }[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  let preview: CompsOutput | null = null; let validation = "";
  try { preview = calculate(input); } catch { validation = "请检查日期、币种、期间、重复代码及数值范围。"; }
  const dirty = !saved || JSON.stringify(input) !== JSON.stringify(saved.input) || mode !== saved.trial.mode;
  // Open/refresh displays the retained server artifact; edits show a local preview.
  if (!dirty && saved) preview = saved.output;
  async function api(body?: object, query = "") {
    const res = await fetch(endpoint + query, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
    if (!res.ok) { const value = await res.json(); throw new Error(value.error || "请求失败"); } return res;
  }
  async function refresh() { const data = await (await api(undefined)).json(); setHistory(data.runs); }
  useEffect(() => { let active = true; fetch(endpoint, { cache: "no-store" }).then(async r => { const data = await r.json(); if (!r.ok) throw new Error(data.error); if (active) setHistory(data.runs); }).catch(e => { if (active) setError(e.message); }); return () => { active = false; }; }, []);
  async function act(work: () => Promise<void>) { setBusy(true); setError(""); try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "请求失败"); } finally { setBusy(false); } }
  async function run(sample = false, replayId?: string) {
    await act(async () => {
      const body = replayId ? { action: "replay", runId: replayId } : sample ? { action: "sample" } : { action: "run", input, mode };
      const fingerprint = JSON.stringify(body);
      if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() };
      const data: Saved = await (await api({ ...body, idempotencyKey: pending.current!.key })).json();
      pending.current = null; setSaved(data); setInput(data.input); setMode(data.trial.mode as "sample" | "upload"); await refresh();
    });
  }
  function download(blob: Blob, name: string) { const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  async function exportRun(format: "json" | "csv") { if (!saved || dirty) return; await act(async () => { const res = await api({ action: "export", runId: saved.runId, format }); download(await res.blob(), `comps-${saved.runId}.${format}`); }); }
  const update = (patch: Partial<CompsInput>) => setInput(v => ({ ...v, ...patch }));
  return <section id="trading-comps" aria-label="可比公司估值试用" className="my-6 rounded-xl border border-[var(--border)] bg-white p-5">
    <h2 className="text-xl font-semibold">可比公司估值 · 样例 / CSV 上传</h2>
    <FinanceReviewNotice />
    <p className="my-2 text-sm">仅合成样例或用户提供数据；联网数据未开放。上传数据不会转换币种或补造缺失数字。</p>
    <div className="my-4 flex flex-wrap gap-3">
      <button className={control} disabled={busy} onClick={() => run(true)}>一键运行合成样例</button>
      <button className={control} disabled={busy} onClick={() => download(new Blob([inputCSV(sampleInput)], { type: "text/csv" }), "trading-comps-template.csv")}>下载标准 CSV 模板</button>
      <label className={control}>上传 CSV（128 KiB / 100 同业）<input aria-label="上传 CSV" type="file" accept=".csv,text/csv" disabled={busy} onChange={e => { const file = e.target.files?.[0]; if (!file) return; void act(async () => { if (file.size > MAX_BYTES) throw new Error("CSV exceeds 128 KiB"); const peers = parseCSV(await file.text()); update({ peers }); setMode("upload"); }); e.target.value = ""; }} /></label>
    </div>
    <fieldset disabled={busy} className="space-y-4">
      <legend className="font-semibold">估值口径（修改即更新未保存预览）</legend>
      <div className="flex flex-wrap gap-3">
        {([ ["as_of", "截止日"], ["currency", "币种 ISO" ] ] as const).map(([key, label]) => <label key={key}>{label}<input className={control} aria-label={label} type={key === "as_of" ? "date" : "text"} value={input[key]} onChange={e => update({ [key]: e.target.value })} /></label>)}
        <label>金额及股数单位<select className={control} value={input.unit} onChange={e => update({ unit: e.target.value as CompsInput["unit"] })}>{["million", "thousand", "ones"].map(u => <option key={u}>{u}</option>)}</select></label>
        {(["ltm", "ntm"] as const).map(k => <label key={k}>{k.toUpperCase()} 期间<input className={control} aria-label={`${k} period`} value={input.period_basis[k]} onChange={e => update({ period_basis: { ...input.period_basis, [k]: e.target.value } })} /></label>)}
        <label>小数位<input className={control} type="number" min="0" max="8" value={input.decimals} onChange={e => update({ decimals: Number(e.target.value) })} /></label>
      </div>
      <p className="text-xs">价格使用币种/股；金额和股数均使用所选单位。空白数值表示缺失，零表示明确为零。来源 ID 用 | 分隔。</p>
      <div className="overflow-x-auto"><table className="text-sm"><caption className="text-left">同业输入 · 可排除、删除及编辑每项事实</caption><thead><tr><th>纳入 / 删除</th>{["ticker", "name", "comparability_reason", "as_of", "currency", "unit", "ltm_period", "ntm_period", ...numericFields, "source_document_ids"].map(f => <th key={f} className="p-2">{f}</th>)}</tr></thead><tbody>{input.peers.map((p, i) => <tr key={i}>
        <td><input type="checkbox" aria-label={`纳入 ${p.ticker}`} checked={p.comparable} onChange={e => update({ peers: input.peers.map((v, j) => j === i ? { ...v, comparable: e.target.checked } : v) })} /><button onClick={() => update({ peers: input.peers.filter((_, j) => j !== i) })} aria-label={`删除 ${p.ticker}`}>删除</button></td>
        {(["ticker", "name", "comparability_reason", "as_of", "currency", "unit", "ltm_period", "ntm_period", ...numericFields, "source_document_ids"] as const).map(f => <td key={f}><input className={`${control} w-32`} aria-label={`${i + 1} ${f}`} value={Array.isArray(p[f]) ? p.source_document_ids.join("|") : p[f] ?? ""} onChange={e => { const value = f === "source_document_ids" ? e.target.value.split("|").filter(Boolean) : (numericFields as readonly string[]).includes(f) ? e.target.value === "" ? null : Number(e.target.value) : e.target.value; update({ peers: input.peers.map((v, j) => j === i ? { ...v, [f]: value } : v) }); }} /></td>)}
      </tr>)}</tbody></table></div>
      <button className={control} disabled={input.peers.length >= 100} onClick={() => update({ peers: [...input.peers, { ...structuredClone(sampleInput.peers[0]), ticker: `NEW${input.peers.length + 1}`, name: "New peer", source_document_ids: [], debt: null, cash: null }] })}>添加同业</button>
    </fieldset>
    <p className="my-3 text-xs">{RULES}</p>
    <p role="status">{busy ? "处理中…" : dirty ? "未保存预览 · 请运行以保存服务器校验结果" : `已保存 ${saved?.runId} · ${saved?.trial.outcome.status} · ${saved?.trial.mode} · ${saved?.replayResult}`}</p>
    {(error || validation) && <p role="alert" className="my-3 text-red-700">{error || validation}</p>}
    <button className={control} disabled={busy || !!validation} onClick={() => run()}>运行并保存</button>
    <button className={control} disabled={busy || dirty || saved?.output.status !== "succeeded"} onClick={() => exportRun("json")}>导出 JSON</button>
    <button className={control} disabled={busy || dirty || saved?.output.status !== "succeeded"} onClick={() => exportRun("csv")}>导出 CSV</button>
    {preview && <div className="my-4 space-y-3">
      <h3 className="font-semibold">EV 桥与倍数 · {preview.status}</h3>
      <div className="overflow-x-auto"><table className="text-sm"><thead><tr>{["同业", "市值", "债务", "现金", "少数权益", "优先股", "净债务", "EV", "EV/Revenue LTM", "EV/EBITDA LTM", "EV/Revenue NTM", "EV/EBITDA NTM"].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead><tbody>{preview.peers.map(p => <tr key={p.ticker}>{[p.ticker, p.equity_value, p.debt, p.cash, p.minority_interest, p.preferred_stock, p.net_debt, p.enterprise_value, ...Object.values(p.multiples)].map((v, i) => <td className="p-2" key={i}>{v}</td>)}</tr>)}</tbody></table></div>
      <h3>样本量与分位数</h3><div className="overflow-x-auto"><table className="text-sm"><thead><tr>{["倍数", "N", "min", "p25", "median", "p75", "max"].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead><tbody>{Object.entries(preview.statistics).map(([metric, stats]) => <tr key={metric}><td>{metric}</td>{Object.values(stats).map((v, i) => <td className="p-2" key={i}>{v}</td>)}</tr>)}</tbody></table></div>
      <h3>排除与数据缺口</h3>{preview.gaps.length ? <ul>{preview.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul> : <p>无已检测缺口；来源真实性由上传者核实。</p>}
    </div>}
    <h3 className="font-semibold">我的最近 25 次运行</h3><button className={control} disabled={busy} onClick={() => act(refresh)}>刷新历史</button>
    <ul>{history.map(r => <li className="my-2 flex flex-wrap gap-3" key={r.id}><span>{r.createdAt} · {r.status} · {r.id}</span><button disabled={busy} className={control} onClick={() => act(async () => { const data: Saved = await (await api(undefined, `?runId=${r.id}`)).json(); setSaved(data); setInput(data.input); setMode(data.trial.mode as "sample" | "upload"); })}>打开</button><button disabled={busy || r.status !== "succeeded"} className={control} onClick={() => run(false, r.id)}>重放</button></li>)}</ul>
  </section>;
}
