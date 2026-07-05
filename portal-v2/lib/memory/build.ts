// 把完成的模型运行/报告/搜索整理成 memory_item（纯函数，无 I/O）。
export type MemoryKind = "model_run" | "report" | "search";
export interface NewMemoryItem { kind: MemoryKind; title: string; content: { text: string; [k: string]: unknown }; source_ref?: string }
interface RunInput { model?: string; company?: string; summary?: string; query?: string; ref?: string; [k: string]: unknown }
export function buildMemoryItem(kind: MemoryKind, input: RunInput): NewMemoryItem {
  const text = kind === "search" ? String(input.query ?? "") : String(input.summary ?? "");
  const rawTitle = kind === "search" ? `搜索：${input.query ?? ""}` : `${input.company ?? "?"} · ${input.model ?? "model"}`;
  return { kind, title: rawTitle.slice(0, 120), content: { text }, source_ref: input.ref ? String(input.ref) : undefined };
}
