/**
 * WP-30/31/33：统一 landing「最近运行」的纯合并/筛选逻辑（客户端与测试共用）。
 *
 * 只做展示级合并与排序，绝不实现公式：数值 run 摘要来自 /api/runs 的
 * resultDisplaySummary（服务端计算），Buffett run 摘要来自 owner-only 列表端点
 * 的安全 DTO。401/403/429/503 等失败按来源降级，绝不让单一来源拖垮整块。
 */

export type RecentRunKind = "model" | "workflow";

export interface RecentRunItem {
  runId: string;
  skillId: string;
  kind: RecentRunKind;
  /** 展示标签（模型名或 workflow 名）。 */
  label: string;
  status: string;
  /** 公司/主体（无则为 null）。 */
  entityName: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface HistorySourceState {
  key: string;
  status: "idle" | "loading" | "ready" | "disabled" | "error";
  /** 失败时的 correlationId（服务端回传）。 */
  correlationId?: string;
  message?: string;
}

/** 稳定合并：createdAt 倒序，相同时间按 runId 倒序（确定性）。 */
export function mergeRecentRuns(items: RecentRunItem[]): RecentRunItem[] {
  return [...items].sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return a.runId < b.runId ? 1 : -1;
  });
}

export interface RecentRunFilters {
  skillId?: string;
  status?: string;
  /** 主体名子串（大小写不敏感）。 */
  entityQuery?: string;
  /** YYYY-MM-DD 起止（含端点）。 */
  fromDate?: string;
  toDate?: string;
}

function inDateRange(iso: string, from?: string, to?: string): boolean {
  const day = iso.slice(0, 10);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

export function filterRecentRuns(items: RecentRunItem[], filters: RecentRunFilters): RecentRunItem[] {
  const query = filters.entityQuery?.trim().toLowerCase();
  return items.filter((item) => {
    if (filters.skillId && item.skillId !== filters.skillId) return false;
    if (filters.status && item.status !== filters.status) return false;
    if (query && !(item.entityName ?? "").toLowerCase().includes(query)) return false;
    if (!inDateRange(item.createdAt, filters.fromDate, filters.toDate)) return false;
    return true;
  });
}

/** 401/403/429/503 → 用户可读文案（不透出内部细节）。 */
export function describeHistoryFailure(status: number, code?: string): { message: string; disabled: boolean } {
  if (status === 401 || status === 403) {
    return { message: "暂无该历史的访问权限", disabled: false };
  }
  if (status === 429) {
    return { message: "请求过于频繁，请稍后重试", disabled: false };
  }
  if (status === 503) {
    return {
      message: code === "RUN_HISTORY_DISABLED" || code === "BUFFETT_WORKFLOW_DISABLED"
        ? "该历史功能尚未启用"
        : "历史服务暂不可用",
      disabled: true,
    };
  }
  return { message: "历史加载失败", disabled: false };
}
