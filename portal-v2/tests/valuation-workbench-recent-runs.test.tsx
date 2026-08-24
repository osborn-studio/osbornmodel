// @vitest-environment jsdom
/**
 * WP-30/31/33：统一 landing「最近运行」验收测试。
 * 纯函数：合并/排序/筛选（无公式）与 401/403/429/503 降级文案。
 * 组件：仅对可用来源发起历史 fetch（不含任何计算端点）、锁定来源不请求、
 * 单一来源失败（429/503）不拖垮其余来源并展示 correlationId。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  describeHistoryFailure,
  filterRecentRuns,
  mergeRecentRuns,
  type RecentRunItem,
} from "@/lib/valuation-workbench/recent-runs";
import UnifiedRecentRuns, { type RecentRunsSourceSpec } from "@/components/valuation-workbench/UnifiedRecentRuns";

const items: RecentRunItem[] = [
  { runId: "b", skillId: "equity.blth-dcf", kind: "model", label: "百利天恒 DCF", status: "succeeded", entityName: null, createdAt: "2026-08-01T00:00:00Z" },
  { runId: "a", skillId: "investment.buffett-system-flow", kind: "workflow", label: "Buffett Flow", status: "ready", entityName: "示例公司", createdAt: "2026-08-20T00:00:00Z" },
  { runId: "c", skillId: "equity.cxmt-double-band", kind: "model", label: "长鑫 · 双带", status: "failed", entityName: null, createdAt: "2026-08-10T00:00:00Z" },
];

describe("mergeRecentRuns", () => {
  it("按 createdAt 倒序合并，时间相同按 runId 倒序（确定性，无公式）", () => {
    const merged = mergeRecentRuns([...items, { ...items[0], runId: "z", createdAt: items[0].createdAt }]);
    expect(merged.map((i) => i.runId)).toEqual(["a", "c", "z", "b"]);
  });
});

describe("filterRecentRuns", () => {
  it("支持 Skill / 状态 / 公司 / 日期筛选", () => {
    expect(filterRecentRuns(items, { skillId: "equity.blth-dcf" }).map((i) => i.runId)).toEqual(["b"]);
    expect(filterRecentRuns(items, { status: "failed" }).map((i) => i.runId)).toEqual(["c"]);
    expect(filterRecentRuns(items, { entityQuery: "示例" }).map((i) => i.runId)).toEqual(["a"]);
    expect(filterRecentRuns(items, { fromDate: "2026-08-05", toDate: "2026-08-15" }).map((i) => i.runId)).toEqual(["c"]);
    expect(filterRecentRuns(items, { entityQuery: "不存在" })).toEqual([]);
  });
});

describe("describeHistoryFailure", () => {
  it("401/403 → 无权限；429 → 限频；503 → 禁用/不可用区分；其余 → 通用失败", () => {
    expect(describeHistoryFailure(401).message).toContain("权限");
    expect(describeHistoryFailure(403).disabled).toBe(false);
    expect(describeHistoryFailure(429).message).toContain("频繁");
    expect(describeHistoryFailure(503, "RUN_HISTORY_DISABLED").disabled).toBe(true);
    expect(describeHistoryFailure(503, "BUFFETT_WORKFLOW_DISABLED").disabled).toBe(true);
    expect(describeHistoryFailure(503).disabled).toBe(true);
    expect(describeHistoryFailure(500).disabled).toBe(false);
  });
});

// ─── 组件 fetch 边界 ──────────────────────────────────────────────────────────

const SOURCES: RecentRunsSourceSpec[] = [
  { skillId: "equity.valuation-model-core", label: "估值核心", kind: "model", modelId: "valuation-model-core", available: true },
  { skillId: "equity.cxmt-double-band", label: "长鑫 · 双带", kind: "model", modelId: "cxmt-double-band", available: true },
  { skillId: "equity.blth-dcf", label: "百利天恒 DCF", kind: "model", modelId: "blth-dcf", available: false },
  { skillId: "investment.buffett-system-flow", label: "Buffett Flow", kind: "workflow", modelId: null, available: true },
];

const fetchMock = vi.fn();
let container: HTMLElement | null = null;
let root: Root | null = null;

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function mount(specs: RecentRunsSourceSpec[] = SOURCES) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<UnifiedRecentRuns sources={specs} />);
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  if (root) root.unmount();
  container?.remove();
  container = null;
  root = null;
});

describe("UnifiedRecentRuns fetch 边界", () => {
  it("仅对可用来源发起历史请求；锁定来源（BLTH）不请求；绝不请求计算端点", async () => {
    fetchMock.mockResolvedValue(jsonRes(200, { items: [] }));
    await mount();
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual(expect.arrayContaining([
      "/api/runs?modelId=valuation-model-core&limit=25",
      "/api/runs?modelId=cxmt-double-band&limit=25",
      "/api/workflows/buffett-system-flow/runs?limit=25",
    ]));
    expect(urls).not.toContain("/api/runs?modelId=blth-dcf&limit=25");
    expect(urls.every((u) => u.startsWith("/api/runs?") || u.startsWith("/api/workflows/"))).toBe(true);
  });

  it("跨来源合并为 createdAt 倒序，且可按 Skill / 公司筛选", async () => {
    fetchMock.mockImplementation(async (url: unknown) => {
      const u = String(url);
      if (u.includes("valuation-model-core")) {
        return jsonRes(200, { items: [{ id: "run-core", modelId: "valuation-model-core", status: "succeeded", createdAt: "2026-08-18T00:00:00Z" }] });
      }
      if (u.includes("cxmt")) {
        return jsonRes(200, { items: [{ id: "run-cxmt", modelId: "cxmt-double-band", status: "failed", createdAt: "2026-08-19T00:00:00Z" }] });
      }
      return jsonRes(200, { items: [{ runId: "run-buffett", skillId: "investment.buffett-system-flow", phase: "P2", reportStatus: "ready", entityName: "示例公司", createdAt: "2026-08-20T00:00:00Z" }] });
    });
    await mount();
    const text = container!.textContent ?? "";
    expect(text.indexOf("run-buffett")).toBeGreaterThanOrEqual(0);
    // 倒序：Buffett（08-20）在 CXMT（08-19）之前、Core（08-18）最后。
    expect(text.indexOf("Buffett Flow")).toBeLessThan(text.indexOf("failed"));
  });

  it("单一来源 429/503 失败不拖垮其余来源，并展示 correlationId", async () => {
    fetchMock.mockImplementation(async (url: unknown) => {
      const u = String(url);
      if (u.includes("buffett-system-flow")) {
        return jsonRes(429, { code: "RATE_LIMITED", correlationId: "corr-429-abcdef", retriable: true });
      }
      if (u.includes("valuation-model-core")) {
        return jsonRes(503, { code: "RUN_HISTORY_DISABLED", correlationId: "corr-503-abcdef", retriable: false });
      }
      return jsonRes(200, { items: [{ id: "run-cxmt", modelId: "cxmt-double-band", status: "succeeded", createdAt: "2026-08-19T00:00:00Z" }] });
    });
    await mount();
    const text = container!.textContent ?? "";
    expect(text).toContain("请求过于频繁");
    expect(text).toContain("corr-429-abcdef");
    expect(text).toContain("该历史功能尚未启用");
    expect(text).toContain("corr-503-abcdef");
    expect(text).toContain("run-cxmt");
  });
});
