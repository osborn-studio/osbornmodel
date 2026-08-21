"use client";
/**
 * WP-30/31/33：统一 landing 的「最近运行」客户端组件。
 *
 * 只在挂载后显式加载最近历史（唯一允许的 fetch），绝不发起计算请求；合并与
 * 筛选交给 lib/valuation-workbench/recent-runs 的纯函数（无公式）。锁定卡片的
 * 历史不请求；各来源 401/403/429/503 独立降级并展示 correlationId。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  describeHistoryFailure,
  filterRecentRuns,
  mergeRecentRuns,
  type HistorySourceState,
  type RecentRunItem,
} from "@/lib/valuation-workbench/recent-runs";

export interface RecentRunsSourceSpec {
  skillId: string;
  label: string;
  kind: "model" | "workflow";
  /** model 来源的 /api/runs modelId；workflow 来源为 null。 */
  modelId: string | null;
  available: boolean;
}

interface Props {
  sources: RecentRunsSourceSpec[];
}

interface ModelRunListItem {
  id: string;
  modelId: string;
  status: string;
  createdAt: string;
}

interface BuffettRunSummaryDto {
  runId: string;
  skillId: string;
  phase: string;
  reportStatus: string;
  entityName: string | null;
  createdAt: string;
}

const LIMIT = 25;

async function fetchJsonSafe(url: string): Promise<{ status: number; body: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    let body: Record<string, unknown> | null = null;
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      body = null;
    }
    return { status: res.status, body };
  } catch {
    return { status: 0, body: null };
  }
}

function correlationOf(body: Record<string, unknown> | null): string | undefined {
  const id = body?.correlationId;
  return typeof id === "string" ? id : undefined;
}

export default function UnifiedRecentRuns({ sources }: Props) {
  const [items, setItems] = useState<RecentRunItem[]>([]);
  const [sourceStates, setSourceStates] = useState<HistorySourceState[]>(() =>
    sources.map((s) => ({ key: s.skillId, status: s.available ? "loading" : "disabled" })),
  );
  const [loaded, setLoaded] = useState(false);
  const [skillFilter, setSkillFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [entityQuery, setEntityQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const load = useCallback(async () => {
    const results = await Promise.all(
      sources.map(async (source): Promise<RecentRunItem[]> => {
        if (!source.available) return [];
        const { status, body } = source.kind === "model"
          ? await fetchJsonSafe(`/api/runs?modelId=${encodeURIComponent(source.modelId ?? "")}&limit=${LIMIT}`)
          : await fetchJsonSafe(`/api/workflows/buffett-system-flow/runs?limit=${LIMIT}`);
        if (status !== 200) {
          const { message, disabled } = describeHistoryFailure(status, typeof body?.code === "string" ? body.code : undefined);
          setSourceStates((prev) =>
            prev.map((s) => (s.key === source.skillId
              ? { ...s, status: disabled ? "disabled" : "error", message, correlationId: correlationOf(body) }
              : s)),
          );
          return [];
        }
        setSourceStates((prev) => prev.map((s) => (s.key === source.skillId ? { ...s, status: "ready" } : s)));
        if (source.kind === "model") {
          const runs = (body?.items ?? []) as ModelRunListItem[];
          return runs
            .filter((run) => typeof run?.id === "string" && typeof run?.createdAt === "string")
            .map((run) => ({
              runId: run.id,
              skillId: source.skillId,
              kind: "model" as const,
              label: source.label,
              status: typeof run.status === "string" ? run.status : "unknown",
              entityName: null,
              createdAt: run.createdAt,
            }));
        }
        const runs = (body?.items ?? []) as BuffettRunSummaryDto[];
        return runs
          .filter((run) => typeof run?.runId === "string" && typeof run?.createdAt === "string")
          .map((run) => ({
            runId: run.runId,
            skillId: source.skillId,
            kind: "workflow" as const,
            label: source.label,
            status: typeof run.reportStatus === "string" ? run.reportStatus : "unknown",
            entityName: typeof run.entityName === "string" ? run.entityName : null,
            createdAt: run.createdAt,
          }));
      }),
    );
    setItems(mergeRecentRuns(results.flat()));
    setLoaded(true);
  }, [sources]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(
    () => filterRecentRuns(items, {
      skillId: skillFilter || undefined,
      status: statusFilter || undefined,
      entityQuery: entityQuery || undefined,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    }),
    [items, skillFilter, statusFilter, entityQuery, fromDate, toDate],
  );

  const statuses = useMemo(() => [...new Set(items.map((i) => i.status))].sort(), [items]);

  return (
    <section aria-labelledby="recent-runs-title" style={{ marginTop: 28 }}>
      <div className="flex items-baseline gap-3 flex-wrap">
        <h3 id="recent-runs-title" style={{ fontSize: 15, fontWeight: 600 }}>最近运行</h3>
        <span style={{ fontSize: 12, color: "var(--soft)" }}>仅在展开时加载历史摘要；本页不执行任何计算。</span>
      </div>

      <div className="grid gap-2" style={{ margin: "12px 0", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        <label style={{ fontSize: 12, color: "var(--muted)" }}>
          Skill
          <select aria-label="按 Skill 筛选" value={skillFilter} onChange={(e) => setSkillFilter(e.target.value)}
            style={{ width: "100%", padding: "5px 8px", border: "1px solid var(--border)", borderRadius: 8, background: "#fff" }}>
            <option value="">全部</option>
            {sources.map((s) => <option key={s.skillId} value={s.skillId}>{s.label}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12, color: "var(--muted)" }}>
          状态
          <select aria-label="按状态筛选" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
            style={{ width: "100%", padding: "5px 8px", border: "1px solid var(--border)", borderRadius: 8, background: "#fff" }}>
            <option value="">全部</option>
            {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 12, color: "var(--muted)" }}>
          公司 / 主体
          <input aria-label="按公司或主体筛选" value={entityQuery} onChange={(e) => setEntityQuery(e.target.value)}
            placeholder="名称包含…" style={{ width: "100%", padding: "5px 8px", border: "1px solid var(--border)", borderRadius: 8, background: "#fff" }} />
        </label>
        <label style={{ fontSize: 12, color: "var(--muted)" }}>
          起始日期
          <input aria-label="按起始日期筛选" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)}
            style={{ width: "100%", padding: "5px 8px", border: "1px solid var(--border)", borderRadius: 8, background: "#fff" }} />
        </label>
        <label style={{ fontSize: 12, color: "var(--muted)" }}>
          结束日期
          <input aria-label="按结束日期筛选" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)}
            style={{ width: "100%", padding: "5px 8px", border: "1px solid var(--border)", borderRadius: 8, background: "#fff" }} />
        </label>
      </div>

      {sourceStates
        .filter((s) => s.status === "error" || s.status === "disabled")
        .map((s) => (
          <p key={s.key} role="note" style={{ fontSize: 12, color: "var(--soft)", margin: "4px 0" }}>
            {s.message}
            {s.correlationId ? `（correlationId: ${s.correlationId}）` : ""}
          </p>
        ))}

      {!loaded ? (
        <p style={{ fontSize: 13, color: "var(--soft)" }} aria-busy="true">正在加载最近运行…</p>
      ) : filtered.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--soft)" }}>暂无符合条件的运行记录。</p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
          {filtered.map((run) => (
            <li key={`${run.skillId}:${run.runId}`}
              style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", background: "#fff", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px", fontSize: 13 }}>
              <span className="num" style={{ fontSize: 11, color: "var(--navy)", background: "#eaf1fb", borderRadius: 6, padding: "1px 6px" }}>{run.label}</span>
              <span className="num" style={{ fontSize: 11, color: "var(--soft)" }}>{run.runId}</span>
              <span style={{ fontWeight: 500 }}>{run.entityName ?? "—"}</span>
              <span className="num" style={{ fontSize: 11, color: run.status === "failed" ? "#b03a5b" : "var(--positive)" }}>{run.status}</span>
              <span className="num" style={{ fontSize: 11, color: "var(--soft)" }}>{run.createdAt}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
