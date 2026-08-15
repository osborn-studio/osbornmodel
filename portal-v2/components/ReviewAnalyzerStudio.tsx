"use client";

import { useMemo, useRef, useState } from "react";
import { parseReviewCsv, parseReviewText } from "@/lib/review-analyzer/input";
import type { ReviewAnalysis, ReviewInput, ReviewSentiment, ReviewSeverity } from "@/lib/review-analyzer/types";

const SAMPLE = [
  "5 | 续航很稳，通勤一整天还有电，耳机也很轻。",
  "4 | 降噪对办公室空调声很有效，连接速度快。",
  "2 | 包装盒到手已经压坏，客服两天才回复。",
  "3 | 音质还可以，但戴两个小时后耳朵会痛。",
  "5 | 外观简洁，操作很直观，会推荐给同事。",
  "1 | 用了三周右耳没有声音，换货流程太慢。",
  "4 | 价格略高，不过续航和做工对得起价格。",
  "3 | 和上一代相比降噪提升明显，但麦克风一般。",
].join("\n");

const SENTIMENT: Record<ReviewSentiment, { label: string; color: string; bg: string }> = {
  positive: { label: "正向", color: "#17653f", bg: "#e9f6ef" },
  neutral: { label: "中性", color: "#526174", bg: "#eef2f7" },
  negative: { label: "负向", color: "#a43543", bg: "#fbecee" },
  mixed: { label: "正负交织", color: "#8a6212", bg: "#faf2dd" },
};

const SEVERITY: Record<ReviewSeverity, { label: string; color: string; bg: string }> = {
  high: { label: "高", color: "#9d2f3d", bg: "#fbeaec" },
  medium: { label: "中", color: "#8a6212", bg: "#faf2dd" },
  low: { label: "低", color: "#386074", bg: "#eaf2f6" },
};

export default function ReviewAnalyzerStudio() {
  const [productName, setProductName] = useState("");
  const [rawText, setRawText] = useState("");
  const [fileReviews, setFileReviews] = useState<ReviewInput[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ReviewAnalysis | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const pastedReviews = useMemo(() => parseReviewText(rawText), [rawText]);
  const reviews = fileReviews ?? pastedReviews;
  const characterCount = reviews.reduce((sum, review) => sum + review.text.length, 0);

  function changeText(value: string) {
    setRawText(value);
    setFileReviews(null);
    setFileName("");
    setError("");
  }

  async function loadCsv(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.size > 2 * 1024 * 1024) {
      setError("CSV 不能超过 2 MB。");
      return;
    }
    try {
      const parsed = parseReviewCsv(await file.text());
      if (parsed.length < 2) throw new Error("CSV 中至少需要两条有效评论");
      setFileReviews(parsed);
      setFileName(file.name);
      setRawText(parsed.map((review) => `${review.rating ?? ""}${review.rating ? " | " : ""}${review.text}`).join("\n"));
      setResult(null);
    } catch (reason) {
      setFileReviews(null);
      setFileName("");
      setError(reason instanceof Error ? reason.message : "CSV 解析失败");
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (reviews.length < 2) { setError("请至少提供 2 条有效评论，每行一条。"); return; }
    if (reviews.length > 60 || characterCount > 30_000) { setError("一次最多分析 60 条、合计 30,000 个字符。"); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/review-analyzer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productName: productName.trim() || undefined, reviews }),
      });
      const body = await response.json().catch(() => ({})) as Partial<ReviewAnalysis> & { error?: string };
      if (!response.ok) { setError(body.error ?? "分析失败，请稍后重试。"); return; }
      if (typeof body.executiveSummary !== "string" || !Array.isArray(body.dimensions)) {
        setError("分析结果结构异常，请重试。");
        return;
      }
      setResult(body as ReviewAnalysis);
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch {
      setError("网络中断，评论尚未分析，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-7 grid items-start gap-5 xl:grid-cols-[390px_minmax(0,1fr)]">
      <form onSubmit={submit} className="rounded-[20px] bg-white p-5 xl:sticky xl:top-[86px]" style={{ border: "1px solid var(--border)", boxShadow: "0 22px 44px -32px rgba(15,27,48,.28)" }}>
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[.16em] text-[var(--gold)]">Input desk</div>
            <h2 className="mt-1 text-[18px] font-semibold tracking-tight">评论样本</h2>
          </div>
          <span className="num rounded-full bg-[#eef2f8] px-2.5 py-1 text-[11px] text-[var(--muted)]">{reviews.length}/60</span>
        </div>

        <label className="block text-[12px] font-medium text-[var(--muted)]" htmlFor="review-product">产品名（选填）</label>
        <input id="review-product" value={productName} onChange={(event) => setProductName(event.target.value)} maxLength={100} placeholder="如：通勤降噪耳机" className="mt-1.5 w-full rounded-[10px] border border-[var(--border)] bg-white px-3 py-2.5 text-[14px] outline-none focus:border-[var(--blue)]" />

        <div className="mt-4 flex items-end justify-between gap-3">
          <label className="block text-[12px] font-medium text-[var(--muted)]" htmlFor="review-text">每行一条评论</label>
          <button type="button" onClick={() => { changeText(SAMPLE); setResult(null); }} className="text-[11.5px] font-semibold text-[var(--blue)]">载入示例</button>
        </div>
        <textarea id="review-text" value={rawText} onChange={(event) => changeText(event.target.value)} rows={13} maxLength={40_000} placeholder={"可直接粘贴：\n5 | 续航很棒，适合通勤\n2 | 包装破损，客服回复慢\n也支持不带评分的普通文本"} className="thin-scroll mt-1.5 w-full resize-y rounded-[12px] border border-[var(--border)] bg-[#fbfcfe] px-3 py-3 font-mono text-[12.5px] leading-6 outline-none focus:border-[var(--blue)]" />

        <div className="mt-3 rounded-[12px] border border-dashed border-[#cbd6e5] bg-[#f8fafc] p-3">
          <label htmlFor="review-csv" className="cursor-pointer text-[12px] font-semibold text-[var(--navy)]">上传 CSV</label>
          <input id="review-csv" type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => void loadCsv(event.target.files?.[0])} />
          <p className="mt-1 text-[11.5px] leading-5 text-[var(--soft)]">识别 review/body/content/评价/内容 与 rating/评分列；文件只在浏览器解析。</p>
          {fileName && <p className="num mt-1 truncate text-[11px] text-[var(--positive)]">已载入 {fileName}</p>}
        </div>

        <div className="mt-4 flex items-center justify-between text-[11.5px] text-[var(--soft)]">
          <span>{characterCount.toLocaleString()} / 30,000 字符</span>
          <span>不保存原始评论</span>
        </div>
        <button type="submit" disabled={busy || reviews.length < 2} className="mt-3 w-full rounded-[11px] border border-[#102341] bg-[var(--navy)] px-4 py-3 text-[13px] font-semibold tracking-[.04em] text-white transition hover:bg-[#172f55] disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? "正在提取 22 维信号…" : "运行 Review Analyzer"}
        </button>
        <p aria-live="polite" className={`mt-3 min-h-5 text-[12px] leading-5 ${error ? "text-[var(--negative)]" : "text-[var(--soft)]"}`}>
          {error || (busy ? "评论作为不可信数据发送到服务端模型，通常需要 15–45 秒。" : "输出主题、VOC、痛点、异常信号、画像与行动建议。")}
        </p>
      </form>

      <div ref={resultRef} style={{ scrollMarginTop: 86 }}>
        {result ? <AnalysisResults result={result} /> : <EmptyState />}
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <section className="overflow-hidden rounded-[20px]" style={{ border: "1px solid var(--border)", background: "var(--surface)" }}>
      <div className="ink-grid px-7 py-8 text-white" style={{ background: "var(--ink-deep)" }}>
        <div className="text-[11px] font-semibold uppercase tracking-[.18em] text-[var(--gold)]">Analysis canvas</div>
        <h2 className="font-display mt-2 text-[26px]">从原话到产品决策</h2>
        <p className="mt-3 max-w-[64ch] text-[13.5px] leading-7 text-[#a8b7cd]">上传或粘贴评论后，这里会形成一张证据化洞察画布。所有结论都尽量绑定原始评论片段；没有证据的维度会明确留空。</p>
      </div>
      <div className="grid gap-px bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-3">
        {["22 维信号矩阵", "主题与情绪密度", "优势 / 痛点归因", "异常信号卡", "核心用户画像", "P0–P2 行动清单"].map((label, index) => (
          <div key={label} className="bg-white p-5">
            <span className="num text-[11px] text-[var(--gold)]">0{index + 1}</span>
            <div className="mt-2 text-[13px] font-semibold text-[var(--ink)]">{label}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function AnalysisResults({ result }: { result: ReviewAnalysis }) {
  const sentiment = SENTIMENT[result.dominantSentiment];
  const categories = [...new Set(result.dimensions.map((dimension) => dimension.category))];
  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-[20px]" style={{ border: "1px solid rgba(201,164,78,.28)", background: "var(--ink-deep)", color: "var(--panel-text)" }}>
        <div className="ink-grid p-6 md:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[.18em] text-[var(--gold)]">VOC brief · {result.productName}</div>
              <h2 className="font-display mt-2 text-[27px]">评论洞察总览</h2>
            </div>
            <span className="rounded-full px-3 py-1 text-[12px] font-semibold" style={{ color: sentiment.color, background: sentiment.bg }}>{sentiment.label}</span>
          </div>
          <p className="mt-4 max-w-[76ch] text-[14px] leading-7 text-[#c6d1e1]">{result.executiveSummary}</p>
          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-white/10 pt-5 sm:grid-cols-5">
            <Metric label="样本" value={String(result.metrics.totalReviews)} />
            <Metric label="有评分" value={String(result.metrics.ratedReviews)} />
            <Metric label="平均评分" value={result.metrics.averageRating === null ? "—" : result.metrics.averageRating.toFixed(2)} />
            <Metric label="正向评分" value={result.metrics.positiveRatingShare === null ? "—" : `${result.metrics.positiveRatingShare}%`} positive />
            <Metric label="负向评分" value={result.metrics.negativeRatingShare === null ? "—" : `${result.metrics.negativeRatingShare}%`} negative />
          </div>
        </div>
      </section>

      <Section title="主题雷达" kicker="Themes" description="提及次数由模型基于当前样本归纳，不外推到总体市场。">
        <div className="space-y-4">
          {result.themes.length === 0 && <EmptyLine />}
          {result.themes.map((theme) => {
            const tone = SENTIMENT[theme.sentiment];
            return (
              <div key={theme.name}>
                <div className="mb-1.5 flex items-center gap-2 text-[12.5px]"><b>{theme.name}</b><span style={{ color: tone.color }}>{tone.label}</span><span className="num ml-auto text-[var(--soft)]">{theme.mentions}/{result.metrics.totalReviews}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-[#edf1f6]"><span className="block h-full rounded-full bg-[var(--blue)]" style={{ width: `${Math.max(3, theme.mentions / result.metrics.totalReviews * 100)}%` }} /></div>
                {theme.evidence[0] && <Quote text={theme.evidence[0]} />}
              </div>
            );
          })}
        </div>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="已验证优势" kicker="Strengths">
          <div className="space-y-3">{result.strengths.length === 0 && <EmptyLine />}{result.strengths.map((item) => <InsightCard key={item.name} title={item.name} meta={`${item.mentions} 条提及`} body={item.implication} quote={item.evidence[0]} tone="positive" />)}</div>
        </Section>
        <Section title="主要痛点" kicker="Pain points">
          <div className="space-y-3">{result.painPoints.length === 0 && <EmptyLine />}{result.painPoints.map((item) => <InsightCard key={item.name} title={item.name} meta={`${SEVERITY[item.severity].label}风险 · ${item.mentions} 条提及`} body={item.action} quote={item.evidence[0]} tone="negative" />)}</div>
        </Section>
      </div>

      {result.anomalies.length > 0 && (
        <Section title="异常信号卡" kicker="Signals" description="需优先复核的非典型组合与风险聚集。">
          <div className="grid gap-3 md:grid-cols-2">{result.anomalies.map((item) => {
            const tone = SEVERITY[item.severity];
            return <article key={`${item.type}-${item.title}`} className="rounded-[14px] border p-4" style={{ borderColor: tone.bg, background: tone.bg }}><div className="flex items-center gap-2"><span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold uppercase" style={{ color: tone.color }}>{tone.label}风险</span><b className="text-[13.5px]">{item.title}</b></div><p className="mt-2 text-[12.5px] leading-6 text-[#49576a]">{item.action}</p>{item.evidence[0] && <Quote text={item.evidence[0]} />}</article>;
          })}</div>
        </Section>
      )}

      <Section title="22 维信号矩阵" kicker="Tag system" description="空白代表样本中没有足够证据，不做属性臆测。">
        <div className="space-y-5">{categories.map((category) => <div key={category}><div className="mb-2 text-[11px] font-semibold uppercase tracking-[.12em] text-[var(--gold)]">{category}</div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{result.dimensions.filter((dimension) => dimension.category === category).map((dimension) => <div key={dimension.key} className="rounded-[12px] border border-[var(--border)] bg-[#fbfcfe] p-3"><div className="flex items-center justify-between gap-2"><b className="text-[12.5px]">{dimension.label}</b><span className="num text-[10.5px] text-[var(--soft)]">{Math.round(dimension.confidence * 100)}%</span></div><p className="mt-1.5 min-h-9 text-[11.5px] leading-5 text-[var(--muted)]">{dimension.signals.join("；") || "未发现有效证据"}</p></div>)}</div></div>)}</div>
      </Section>

      <div className="grid gap-5 lg:grid-cols-[.85fr_1.15fr]">
        <Section title="核心画像" kicker="Personas">
          <div className="space-y-3">{result.personas.length === 0 && <EmptyLine />}{result.personas.map((persona) => <article key={persona.name} className="rounded-[13px] border border-[var(--border)] p-4"><div className="flex items-center justify-between gap-2"><b className="text-[13.5px]">{persona.name}</b><span className="num text-[12px] text-[var(--blue)]">{persona.sharePct}%</span></div><div className="mt-2 flex flex-wrap gap-1.5">{persona.needs.map((need) => <span key={need} className="rounded-md bg-[#eef2f8] px-2 py-1 text-[11px] text-[var(--muted)]">{need}</span>)}</div>{persona.evidence[0] && <Quote text={persona.evidence[0]} />}</article>)}</div>
        </Section>
        <Section title="行动清单" kicker="Action board">
          <div className="space-y-2">{result.actions.length === 0 && <EmptyLine />}{result.actions.map((action, index) => <article key={`${action.priority}-${action.title}`} className="grid gap-3 rounded-[13px] border border-[var(--border)] p-4 sm:grid-cols-[44px_1fr]"><span className={`num grid h-9 w-9 place-items-center rounded-[9px] text-[11px] font-bold ${action.priority === "P0" ? "bg-[#fbeaec] text-[#a13241]" : action.priority === "P1" ? "bg-[#faf2dd] text-[#8a6212]" : "bg-[#eaf2f6] text-[#386074]"}`}>{action.priority}</span><div><div className="flex items-baseline justify-between gap-3"><b className="text-[13.5px]">{action.title}</b><span className="num text-[10px] text-[var(--soft)]">#{String(index + 1).padStart(2, "0")}</span></div><p className="mt-1 text-[12px] leading-5 text-[var(--muted)]">{action.rationale}</p>{action.impact && <p className="mt-1 text-[11.5px] font-medium text-[var(--positive)]">预期：{action.impact}</p>}</div></article>)}</div>
        </Section>
      </div>
    </div>
  );
}

function Metric({ label, value, positive, negative }: { label: string; value: string; positive?: boolean; negative?: boolean }) {
  return <div><div className="text-[10px] uppercase tracking-[.1em] text-[#8fa1bc]">{label}</div><div className="num mt-1 text-[19px] font-semibold" style={{ color: positive ? "#77d1a0" : negative ? "#ef9aa5" : "#eef4fc" }}>{value}</div></div>;
}

function Section({ title, kicker, description, children }: { title: string; kicker: string; description?: string; children: React.ReactNode }) {
  return <section className="rounded-[20px] bg-white p-5 md:p-6" style={{ border: "1px solid var(--border)", boxShadow: "0 20px 42px -34px rgba(15,27,48,.22)" }}><div className="mb-5 flex flex-wrap items-end justify-between gap-2 border-b border-[var(--border-soft)] pb-4"><div><div className="text-[10.5px] font-semibold uppercase tracking-[.15em] text-[var(--gold)]">{kicker}</div><h3 className="mt-1 text-[17px] font-semibold tracking-tight">{title}</h3></div>{description && <p className="max-w-[50ch] text-[11.5px] leading-5 text-[var(--soft)]">{description}</p>}</div>{children}</section>;
}

function InsightCard({ title, meta, body, quote, tone }: { title: string; meta: string; body: string; quote?: string; tone: "positive" | "negative" }) {
  return <article className="rounded-[13px] border p-4" style={{ borderColor: tone === "positive" ? "#d8eadf" : "#efdadd", background: tone === "positive" ? "#f5fbf7" : "#fff8f8" }}><div className="flex items-start justify-between gap-3"><b className="text-[13.5px]">{title}</b><span className="num shrink-0 text-[10.5px] text-[var(--soft)]">{meta}</span></div>{body && <p className="mt-2 text-[12px] leading-5 text-[var(--muted)]">{body}</p>}{quote && <Quote text={quote} />}</article>;
}

function Quote({ text }: { text: string }) {
  return <blockquote className="mt-2 border-l-2 border-[var(--gold-dim)] pl-2.5 text-[11.5px] italic leading-5 text-[var(--soft)]">“{text}”</blockquote>;
}

function EmptyLine() {
  return <p className="text-[12px] text-[var(--soft)]">当前样本没有足够证据。</p>;
}
