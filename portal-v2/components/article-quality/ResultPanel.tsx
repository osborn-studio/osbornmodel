"use client";

import DimensionCard from "./DimensionCard";
import { DIMENSIONS, evidenceText, improvementHints } from "@/lib/article-quality/hints";
import { PROFILE_LABEL } from "@/lib/article-quality/config";
import type { AnalysisDetails, AnalysisResult } from "@/lib/article-quality/types";

const LEVELS: Record<string, { label: string; color: string; bg: string }> = {
  S: { label: "S · 深度优质", color: "#17653f", bg: "#e9f6ef" },
  A: { label: "A · 良好", color: "#1f3864", bg: "#eef2f7" },
  B: { label: "B · 合格", color: "#8a6212", bg: "#faf2dd" },
  C: { label: "C · 待改进", color: "#9d2f3d", bg: "#fbeaec" },
};

const EMPTY: AnalysisResult = {
  score: 0,
  level: "C",
  max_score: 110,
  fast_rejected: false,
  profile: null,
  details: {} as AnalysisDetails,
};

export default function ResultPanel({ result: submitted }: { result: AnalysisResult | null }) {
  const result = submitted ?? EMPTY;
  const lv = LEVELS[result.level] ?? LEVELS.C;
  const hints = submitted ? improvementHints(result) : [];
  return (
    <section aria-label="分析结果" aria-live="polite" className="mt-6">
      <div className="rounded-[14px] border border-[var(--border)] bg-white p-5">
        <div className="flex flex-wrap items-center gap-5">
          <div className="num">
            <span className="text-[38px] font-bold leading-none text-[var(--ink)]">{result.score}</span>
            <span className="text-[15px] font-semibold text-[var(--muted)]"> /{result.max_score}</span>
          </div>
          <span
            className="num rounded-full px-3 py-1.5 text-[12px] font-semibold"
            style={{ color: lv.color, background: lv.bg }}
            aria-label={`评级 ${result.level}`}
          >
            {lv.label}
          </span>
          {result.profile ? (
            <span className="num rounded-full border border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--muted)]">
              画像：{PROFILE_LABEL[result.profile]}
            </span>
          ) : null}
        </div>
        {result.fast_rejected ? (
          <p role="status" className="mt-3 rounded-[9px] px-3 py-2 text-[12px] leading-5" style={{ color: "#9d2f3d", background: "#fbeaec" }}>
            已快速拒绝：正文少于 200 字，或标题命中快拒词（早报 / 晚安 / 快讯 / 一图读懂 / 速看 / 速报 / 早安）。计 0 分、C 级，不进入八维评分。
          </p>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {DIMENSIONS.map((dim) => {
          const d = result.details[dim.id];
          const score = d?.score ?? 0;
          const max = d?.max ?? dimMax(dim.id);
          const needsHint = !result.fast_rejected && score < max;
          return (
            <DimensionCard
              key={dim.id}
              name={dim.name}
              score={score}
              max={max}
              analyzed={!result.fast_rejected && !!d}
              evidence={evidenceText(dim.id, result)}
              hint={needsHint ? dim.hint : undefined}
            />
          );
        })}
      </div>

      {!submitted ? (
        <p className="mt-3 text-[12px] text-[var(--muted)]">等待分析：输入标题与正文后点击“开始分析”。</p>
      ) : null}

      {submitted ? (
        hints.length > 0 ? (
          <div className="mt-4 rounded-[14px] border border-[var(--border)] bg-white p-5">
            <h3 className="text-[13px] font-semibold">针对性改进建议</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[12px] leading-5 text-[var(--muted)]">
              {hints.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="mt-4 text-[12px] text-[var(--positive)]">八个维度全部满分，无需改进。</p>
        )
      ) : null}
    </section>
  );
}

function dimMax(id: string): number {
  const fallback: Record<string, number> = {
    depth: 30,
    data_indicators: 10,
    domain_terms: 8,
    citations: 7,
    headings: 10,
    lists: 8,
    conclusion: 7,
    research_value: 30,
  };
  return fallback[id] ?? 0;
}
