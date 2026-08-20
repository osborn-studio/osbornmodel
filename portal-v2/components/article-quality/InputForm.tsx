"use client";

import { PROFILE_IDS, PROFILE_LABEL } from "@/lib/article-quality/config";
import type { ProfileId } from "@/lib/article-quality/types";

export default function InputForm({
  title,
  category,
  body,
  error,
  onTitle,
  onCategory,
  onBody,
  onFile,
  onSample,
  onSubmit,
}: {
  title: string;
  category: ProfileId;
  body: string;
  error: string;
  onTitle: (v: string) => void;
  onCategory: (v: ProfileId) => void;
  onBody: (v: string) => void;
  onFile: (file: File | undefined) => void;
  onSample: () => void;
  onSubmit: () => void;
}) {
  return (
    <form
      className="rounded-[14px] border border-[var(--border)] bg-white p-5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <div>
          <label htmlFor="aq-title" className="block text-[12px] font-semibold text-[var(--ink)]">
            文章标题
          </label>
          <input
            id="aq-title"
            required
            value={title}
            onChange={(e) => onTitle(e.target.value)}
            placeholder="例如：投资估值财务分析策略研报"
            className="mt-1.5 w-full rounded-[9px] border border-[var(--border)] px-3 py-2 text-[13px] outline-none focus:border-[var(--blue)]"
          />
        </div>
        <div>
          <label htmlFor="aq-category" className="block text-[12px] font-semibold text-[var(--ink)]">
            领域画像（六选一）
          </label>
          <select
            id="aq-category"
            value={category}
            onChange={(e) => onCategory(e.target.value as ProfileId)}
            className="mt-1.5 w-full rounded-[9px] border border-[var(--border)] bg-white px-3 py-2 text-[13px] outline-none focus:border-[var(--blue)]"
          >
            {PROFILE_IDS.map((id) => (
              <option key={id} value={id}>
                {PROFILE_LABEL[id]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label htmlFor="aq-body" className="block text-[12px] font-semibold text-[var(--ink)]">
            正文内容
          </label>
          <span className="num text-[11px] text-[var(--muted)]" aria-live="polite">
            {body.length} 字
          </span>
        </div>
        <textarea
          id="aq-body"
          required
          value={body}
          onChange={(e) => onBody(e.target.value)}
          rows={12}
          placeholder="粘贴文章正文，或上传本地 .md/.txt 文件。少于 200 字会被快速拒绝。"
          className="mt-1.5 w-full resize-y rounded-[9px] border border-[var(--border)] px-3 py-2 text-[13px] leading-6 outline-none focus:border-[var(--blue)]"
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="num cursor-pointer rounded-[9px] border border-[var(--border)] bg-white px-3 py-2 text-[11px] text-[var(--muted)] hover:border-[var(--blue)]">
          上传 .md/.txt
          <input
            type="file"
            accept=".md,.txt,text/markdown,text/plain"
            className="sr-only"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </label>
        <button
          type="button"
          onClick={onSample}
          className="num rounded-[9px] border border-[var(--border)] bg-white px-3 py-2 text-[11px] text-[var(--muted)] hover:border-[var(--blue)]"
        >
          载入示例
        </button>
        <button
          type="submit"
          className="num rounded-[9px] bg-[var(--navy)] px-4 py-2 text-[12px] font-semibold text-white hover:opacity-90"
        >
          开始分析
        </button>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-[12px] text-[var(--negative)]">
          {error}
        </p>
      ) : null}
      <p className="mt-3 text-[11px] leading-5 text-[var(--muted)]">
        全程浏览器本地计算：零网络请求、零存储，正文仅作为文本扫描，绝不执行。
      </p>
    </form>
  );
}
