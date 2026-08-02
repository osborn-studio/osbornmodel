export type ResearchJobStatus = "queued" | "running" | "done" | "failed" | "cancelled";

export interface ResearchQueueStatus {
  state: "queued" | "leased" | "done" | "failed" | "dead" | "cancelled";
  attempts: number;
  maxAttempts: number;
  nextRunAt: number;
  cancelable: boolean;
}

export interface ResearchJobSummary {
  id: string;
  company: string;
  status: ResearchJobStatus;
  stage: string | null;
  progress: number;
  createdAt: string;
  queue: ResearchQueueStatus | null;
}

export const RESEARCH_STATUS_LABEL: Record<ResearchJobStatus, string> = {
  queued: "排队中",
  running: "研究中",
  done: "已完成",
  failed: "失败",
  cancelled: "已取消",
};

export function deliveryLabel(queue: ResearchQueueStatus | null): string | null {
  if (!queue) return null;
  if (queue.state === "queued" && queue.attempts > 0) {
    return `等待重试 · 已投递 ${queue.attempts}/${queue.maxAttempts}`;
  }
  if (queue.state === "queued") return `等待投递 · 上限 ${queue.maxAttempts} 次`;
  if (queue.state === "leased") return `执行租约中 · 第 ${queue.attempts}/${queue.maxAttempts} 次`;
  if (queue.state === "dead") return `已进入死信 · ${queue.attempts}/${queue.maxAttempts}`;
  if (queue.state === "cancelled") return "投递已取消";
  return `投递 ${queue.state} · ${queue.attempts}/${queue.maxAttempts}`;
}
