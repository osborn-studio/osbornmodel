"use client";

// 瘦编排器：从 components/DcfStudio.tsx 的默认导出主体（原第 128-326 行）逐字迁移状态/请求逻辑，
// 渲染改为组合 DcfForm（左假设栏）+ DcfViz（右结果区）。原文件内的作用域样式 <Styles/> 一并保留，
// 因 DcfForm/DcfViz 仍依赖其中的 rf-* class。旧页面专属头部已移除，chrome 交由 ModelShell 负责。

import { useEffect, useRef, useState } from "react";
import { buildDraft, draftToFlat } from "@/lib/models/dcf/transform";
import type { DcfResult, Draft } from "@/lib/models/dcf/types";
import { DcfForm } from "./DcfForm";
import { DcfFreshDataNotice } from "./DcfFreshDataNotice";
import { DcfViz } from "./DcfViz";

const STORAGE_KEY = "rf_dcf_last";
const REQUEST_TIMEOUT_MS = 120_000;
const RECOMPUTE_TIMEOUT_MS = 45_000;

/* ════════════════════════ 主组件 ════════════════════════ */
export default function DcfStudio() {
  const [company, setCompany] = useState("");
  const [result, setResult] = useState<DcfResult | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);             // 首次 LLM 建模
  const [recomputing, setRecomputing] = useState(false); // 确定性重算
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const frame = useRef<HTMLIFrameElement | null>(null);

  // 恢复上次结果
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const r = JSON.parse(raw) as DcfResult;
        setResult(r);
        setDraft(buildDraft(r));
      }
    } catch { /* 损坏数据忽略 */ }
    finally { setHydrated(true); }
  }, []);

  function persist(r: DcfResult | null, resetDraft = true) {
    setResult(r);
    if (r && resetDraft) setDraft(buildDraft(r));
    if (!r) setDraft(null);
    setDirty(false);
    try {
      if (r) localStorage.setItem(STORAGE_KEY, JSON.stringify(r));
      else localStorage.removeItem(STORAGE_KEY);
    } catch { /* 隐私模式等忽略 */ }
  }

  async function generate() {
    const name = company.trim();
    if (!name) return;
    setError("");
    setBusy(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch("/api/dcf", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company: name }), signal: ctrl.signal,
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "生成失败，请稍后重试");
        return;
      }
      persist((await res.json()) as DcfResult);
    } catch (e) {
      setError((e as Error)?.name === "AbortError" ? "请求超时（建模通常需 30-60 秒），请稍后重试" : "网络错误，请稍后重试");
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  async function recompute() {
    if (!result || !draft) return;
    setError("");
    setRecomputing(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), RECOMPUTE_TIMEOUT_MS);
    try {
      const res = await fetch("/api/dcf/recompute", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ company: result.company, assumptions: draftToFlat(draft, result) }),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "重算失败，请检查假设后重试");
        return;
      }
      // 重算保留当前编辑草稿（不覆盖用户输入），仅更新计算结果。
      const next = (await res.json()) as DcfResult;
      persist({ ...next, freshData: result.freshData }, false);
    } catch (e) {
      setError((e as Error)?.name === "AbortError" ? "重算超时，请稍后重试" : "网络错误，请稍后重试");
    } finally {
      clearTimeout(timer);
      setRecomputing(false);
    }
  }

  function setLine(i: number, patch: Partial<Draft["lines"][number]>) {
    setDraft((d) => d && ({ ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
    setDirty(true);
  }
  function addLine() {
    setDraft((d) => d && ({ ...d, lines: [...d.lines, { name: "新分部", baseRevenue: "0", cagr: "0" }] }));
    setDirty(true);
  }
  function removeLine(i: number) {
    setDraft((d) => d && ({ ...d, lines: d.lines.filter((_, j) => j !== i) }));
    setDirty(true);
  }
  function setNum(key: keyof Omit<Draft, "lines">, v: string) {
    setDraft((d) => d && ({ ...d, [key]: v }));
    setDirty(true);
  }
  function resetDraft() {
    if (result) { setDraft(buildDraft(result)); setDirty(false); }
  }

  const unit = result?.assumptions?.currencyUnit ?? ""; // 亿/百万：用于 EV/股权/收入等总量
  // 每股价值单位 = 币种/股（元/$/HK$），与「亿」不同——每股是绝对货币单位，不带「亿」。
  const cur = result?.currency ?? "CNY";
  const perUnit = cur === "USD" ? "$" : cur === "HKD" ? "HK$" : "¥";
  const money = (v: number | undefined, digits = 2) =>
    v == null || !Number.isFinite(v) ? "—" : `${num(v, digits)}${unit}`;
  const perShareFmt = (v: number | undefined, digits = 2) =>
    v == null || !Number.isFinite(v) ? "—" : `${perUnit}${num(v, digits)}`;

  return (
    <div style={{ marginTop: 28 }}>
      <Styles />

      {/* ── 公司输入区 ── */}
      <div className="rf-card" style={{ padding: 22 }}>
        <label className="block" style={{ fontSize: 11.5, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 8 }}>公司名 *</label>
        <div className="flex gap-3 flex-wrap">
          <input className="rf-input" style={{ flex: "1 1 280px" }} value={company}
            onChange={(e) => setCompany(e.target.value)}
            disabled={!hydrated || busy}
            placeholder="如：宁德时代 / Apple / 比亚迪…"
            onKeyDown={(e) => { if (e.key === "Enter" && !busy) void generate(); }} />
          <button type="button" className="rf-btn rf-btn-primary" disabled={!hydrated || busy || !company.trim()} onClick={() => void generate()}>
            {busy ? "建模中…" : "生成估值"}
          </button>
          {result && !busy && (
            <button type="button" className="rf-btn rf-btn-ghost" style={{ color: "var(--negative)" }} onClick={() => persist(null)}>清空</button>
          )}
        </div>
        {busy && (
          <div className="flex items-center gap-2.5" style={{ marginTop: 14, color: "var(--muted)", fontSize: 13 }}>
            <span className="rf-spin" /> 研究与建模中…（约 30-60 秒，AI 正在解构收入与成本结构）
          </div>
        )}
        {error && <p style={{ color: "var(--negative)", fontSize: 13, marginTop: 12, fontWeight: 500 }}>{error}</p>}
        {result?.freshData && <DcfFreshDataNotice data={result.freshData} />}
      </div>

      {/* ── 结果区：左假设栏 + 右结果 ── */}
      {result && draft && (
        <div className="rf-grid" style={{ marginTop: 22 }}>
          <DcfForm
            draft={draft} result={result} unit={unit} dirty={dirty} recomputing={recomputing}
            setNum={setNum} setLine={setLine} addLine={addLine} removeLine={removeLine}
            onRecompute={() => void recompute()} onReset={resetDraft}
          />

          <DcfViz
            result={result} unit={unit} perUnit={perUnit} recomputing={recomputing}
            money={money} perShareFmt={perShareFmt} frame={frame}
          />
        </div>
      )}
    </div>
  );
}

/* 数字格式化（仅供上方公司输入区/编排层的 money/perShareFmt 使用，逐字保留自原 components/DcfStudio.tsx）。 */
function num(v: number | undefined | null, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/* ════════════════════════ 作用域样式 ════════════════════════ */
function Styles() {
  return (
    <style>{`
      .rf-grid { display: grid; gap: 20px; align-items: start; grid-template-columns: 1fr; }
      @media (min-width: 1024px) { .rf-grid { grid-template-columns: 320px 1fr; } }

      .rf-card { background: var(--surface); border: 1px solid var(--border); border-radius: 18px;
        box-shadow: 0 1px 2px rgba(15,27,48,.04), 0 18px 36px -28px rgba(15,27,48,.22); }
      .rf-section-title { font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: var(--blue); font-weight: 600; margin-bottom: 14px; }

      .rf-input { width: 100%; padding: 10px 13px; border-radius: 10px; font-size: 14px;
        border: 1px solid var(--border); background: var(--surface); color: var(--ink); outline: none; transition: border-color .15s, box-shadow .15s; }
      .rf-input:focus { border-color: var(--blue); box-shadow: 0 0 0 3px rgba(46,117,182,.14); }
      .rf-input-sm { padding: 7px 10px; font-size: 12.5px; }

      .rf-btn { display: inline-flex; align-items: center; gap: 7px; padding: 10px 22px; border-radius: 10px;
        font-weight: 600; font-size: 14px; cursor: pointer; border: 1px solid transparent; transition: transform .1s, box-shadow .15s, opacity .15s; }
      .rf-btn:disabled { opacity: .55; cursor: not-allowed; }
      .rf-btn:not(:disabled):active { transform: translateY(1px); }
      .rf-btn-primary { color: #fff; border: 0;
        background: linear-gradient(135deg,var(--navy),var(--navy2));
        box-shadow: 0 10px 22px -10px rgba(46,90,158,.8), inset 0 1px 0 rgba(255,255,255,.18); }
      .rf-btn-ghost { background: var(--surface); color: var(--ink); border: 1px solid var(--border); }
      .rf-btn-ghost:not(:disabled):hover { background: var(--border-soft); }

      .rf-link { font-size: 12.5px; font-weight: 600; color: var(--blue); background: none; border: 0; cursor: pointer; padding: 0; }
      .rf-link:hover { text-decoration: underline; }

      /* 假设栏 */
      .rf-rail { background: var(--surface); border: 1px solid var(--border); border-radius: 18px; overflow: hidden; align-self: start;
        box-shadow: 0 1px 2px rgba(15,27,48,.04), 0 18px 36px -30px rgba(15,27,48,.2); }
      @media (min-width: 1024px) { .rf-rail { position: sticky; top: 78px; } }
      .rf-rail-body { max-height: calc(100dvh - 220px); overflow: auto; }
      @media (max-width: 1023px) { .rf-rail-body { max-height: none; } }
      .rf-summary { display: flex; align-items: center; justify-content: space-between; cursor: pointer; user-select: none;
        padding: 12px 16px; font-weight: 600; font-size: 12.5px; color: var(--navy); }
      .rf-field { display: flex; align-items: center; gap: 6px; border-radius: 9px; background: #f7f9fc;
        border: 1px solid var(--border); padding: 7px 9px; transition: border-color .15s, box-shadow .15s; }
      .rf-field:focus-within { border-color: var(--blue); box-shadow: 0 0 0 3px rgba(46,117,182,.12); }
      .rf-line { border: 1px solid var(--border-soft); border-radius: 11px; padding: 10px; background: #fbfcfe; }
      .rf-x { width: 26px; height: 26px; flex: 0 0 auto; border-radius: 7px; border: 1px solid var(--border); background: var(--surface);
        color: var(--muted); font-size: 17px; line-height: 1; cursor: pointer; }
      .rf-x:hover:not(:disabled) { color: var(--negative); border-color: #f3c4c4; background: #fdecec; }
      .rf-x:disabled { opacity: .4; cursor: not-allowed; }
      .rf-add { width: 100%; padding: 8px; border-radius: 9px; border: 1px dashed var(--border); background: transparent;
        color: var(--blue); font-size: 12.5px; font-weight: 600; cursor: pointer; }
      .rf-add:hover { background: var(--border-soft); }
      .rf-recalc { display: inline-flex; align-items: center; gap: 7px; color: #fff; font-size: 13px; font-weight: 600;
        border: 0; border-radius: 10px; padding: 8px 15px; cursor: pointer;
        background: linear-gradient(135deg,var(--navy),var(--navy2));
        box-shadow: 0 8px 18px -9px rgba(46,90,158,.8), inset 0 1px 0 rgba(255,255,255,.2); }
      .rf-recalc:disabled { opacity: .7; cursor: progress; }

      /* hero */
      .rf-hero { position: relative; overflow: hidden; border-radius: 18px; padding: 24px 26px; color: #eaf2fd;
        background: radial-gradient(120% 120% at 88% -25%,rgba(70,150,210,.45),transparent 58%),linear-gradient(135deg,#16294a,#234b86);
        box-shadow: 0 24px 48px -26px rgba(20,40,80,.7); }
      .rf-hero-grid { position: absolute; inset: 0;
        background-image: linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);
        background-size: 32px 32px; -webkit-mask-image: radial-gradient(110% 90% at 82% 8%,#000,transparent 72%);
        mask-image: radial-gradient(110% 90% at 82% 8%,#000,transparent 72%); }

      /* tables */
      .rf-table { border-collapse: collapse; }
      .rf-table th { font-weight: 500; color: var(--soft); font-size: 11px; padding: 9px 11px;
        border-bottom: 1px solid var(--border); white-space: nowrap; letter-spacing: .02em; }
      .rf-table td { font-size: 13px; padding: 9px 11px; border-bottom: 1px solid var(--border-soft); white-space: nowrap; }
      .rf-row { transition: background .12s; }
      .rf-row:hover { background: var(--border-soft); }
      .rf-sticky { position: sticky; top: 0; background: var(--surface); z-index: 1; }

      .rf-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--positive); margin-right: 7px; vertical-align: middle; }
      .rf-tag { margin-left: 8px; font-size: 9.5px; font-weight: 700; letter-spacing: .04em; color: var(--positive);
        background: rgba(31,122,77,.1); border-radius: 5px; padding: 2px 6px; vertical-align: middle; }
      .rf-pill { margin-left: 7px; font-size: 9.5px; font-weight: 700; border-radius: 5px; padding: 1px 5px; vertical-align: middle; }
      .rf-pill-low { color: var(--muted); background: var(--border-soft); }
      .rf-pill-high { color: var(--positive); background: rgba(31,122,77,.1); }

      /* spinner + fade-in */
      .rf-spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid rgba(46,117,182,.25);
        border-top-color: var(--blue); display: inline-block; animation: rf-rot .7s linear infinite; }
      .rf-spin-light { border: 2px solid rgba(255,255,255,.35); border-top-color: #fff; }
      @keyframes rf-rot { to { transform: rotate(360deg); } }
      .rf-fade { opacity: 0; transform: translateY(8px); animation: rf-in .5s cubic-bezier(.22,.61,.36,1) forwards; }
      @keyframes rf-in { to { opacity: 1; transform: none; } }
      @media (prefers-reduced-motion: reduce) {
        .rf-fade { animation: none; opacity: 1; transform: none; }
        .rf-spin, .rf-spin-light { animation: none; }
      }
    `}</style>
  );
}
