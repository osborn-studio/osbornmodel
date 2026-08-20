"use client";

import { useRef, useState } from "react";
import InputForm from "./InputForm";
import ResultPanel from "./ResultPanel";
import { analyze } from "@/lib/article-quality/engine";
import { SAMPLES } from "@/lib/article-quality/samples";
import type { AnalysisResult, ProfileId } from "@/lib/article-quality/types";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const ALLOWED_FILE_EXTENSION = /\.(md|txt)$/i;

export default function ArticleQualityStudio() {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ProfileId>("finance");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setError("");
    if (!ALLOWED_FILE_EXTENSION.test(file.name)) {
      setError("仅支持 .md 或 .txt 文件。");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("文件不能超过 2 MB。");
      return;
    }
    try {
      const text = await file.text();
      setBody(text);
      setResult(null);
    } catch {
      setError("无法读取该文件，请重新选择或直接粘贴正文。");
    }
  }

  function loadSample() {
    const sample = SAMPLES[category] ?? SAMPLES.finance;
    setTitle(sample.title);
    setBody(sample.body);
    setError("");
    setResult(null);
  }

  function submit() {
    setError("");
    if (!title.trim()) {
      setError("请填写文章标题（标题参与快拒与研究价值匹配）。");
      return;
    }
    if (!body.trim()) {
      setError("请填写文章正文，或上传本地 .md/.txt 文件。");
      return;
    }
    try {
      setResult(analyze(title, body, category));
      window.requestAnimationFrame(() => {
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "分析失败。");
    }
  }

  return (
    <div>
      <InputForm
        title={title}
        category={category}
        body={body}
        error={error}
        onTitle={(v) => {
          setTitle(v);
          setResult(null);
        }}
        onCategory={(v) => {
          setCategory(v);
          setResult(null);
        }}
        onBody={(v) => {
          setBody(v);
          setResult(null);
        }}
        onFile={loadFile}
        onSample={loadSample}
        onSubmit={submit}
      />
      <div ref={resultRef}>
        <ResultPanel result={result} />
      </div>
    </div>
  );
}
