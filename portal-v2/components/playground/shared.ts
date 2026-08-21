/**
 * WP-13：共享 Playground 展示组件的最小公共类型与纯展示辅助。
 *
 * 只包含标签映射、状态文案与键盘焦点轮转等纯函数；任何估值公式、
 * gate 判定或引擎逻辑都不得出现在 UI 层（ADR-VS-001/002）。
 */
import type { AuditCheck, EvidenceRecord, Warning } from "@/lib/playground/types";

export type { AuditCheck, EvidenceRecord, Warning };

export const CHECK_SCOPE_LABELS: Record<AuditCheck["scope"], string> = {
  source: "来源 source",
  engine: "引擎 engine",
  run: "本次运行 run",
};

export const CHECK_STATUS_TEXT: Record<AuditCheck["status"], string> = {
  pass: "通过",
  fail: "未通过",
  "not-run": "未执行",
};

export const EPISTEMIC_STATUS_TEXT: Record<EvidenceRecord["epistemicStatus"], string> = {
  fact: "事实",
  assumption: "假设",
  inference: "推断",
};

export const CONFIDENCE_TEXT: Record<EvidenceRecord["confidence"], string> = {
  high: "高",
  medium: "中",
  low: "低",
};

/** not-only-by-color：状态同时用文本标签表达（WCAG 1.4.1）。 */
export function checkStatusColor(status: AuditCheck["status"]): string {
  return status === "pass" ? "var(--positive)" : status === "fail" ? "var(--negative)" : "var(--muted)";
}

export function formatObservedValue(value: number | string | boolean | undefined): string {
  if (value === undefined) return "—";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "—";
  if (typeof value === "boolean") return value ? "true" : "false";
  return value;
}

/**
 * ARIA Tabs 模式的键盘焦点轮转（WAI-ARIA Authoring Practices）。
 * 纯函数，便于脱离 DOM 单测；方向键循环，Home/End 跳转首末。
 */
export function nextSelectedIndex(
  key: string,
  currentIndex: number,
  count: number,
): number | null {
  if (count <= 0) return null;
  const clamp = (index: number) => ((index % count) + count) % count;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return clamp(currentIndex + 1);
    case "ArrowLeft":
    case "ArrowUp":
      return clamp(currentIndex - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
