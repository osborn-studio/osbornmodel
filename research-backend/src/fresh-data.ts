// 为模型注入「最新数据」：用 authoritative 意图查实体，整理为带引用且可持久化的 facts。
// 搜索失败仍不阻断估值，但必须返回明确 degraded 状态，绝不能再与“成功但无结果”混为一谈。
import type { SearchProvider, SearchResult } from "./providers/types";

export type FreshDataStatus = "fresh" | "empty" | "degraded";
export type FreshDataDegradationReason = "SEARCH_NOT_CONFIGURED" | "SEARCH_FAILED";

export interface FreshFact {
  field: string;
  value: string;
  source: { title: string; url: string; domain?: string; date?: string };
}

export interface FreshData {
  entity: string;
  fields: string[];
  query: string;
  asOf: string;
  attemptedAt: string;
  completedAt: string;
  provider: string;
  status: FreshDataStatus;
  degradationReason: FreshDataDegradationReason | null;
  facts: FreshFact[];
  notes?: string;
}

export type FreshDataRequest = { entity: string; fields: string[] };

function normalize(req: FreshDataRequest): FreshDataRequest {
  return {
    entity: req.entity.trim().slice(0, 256),
    fields: req.fields.map((field) => field.trim()).filter(Boolean).slice(0, 20).map((field) => field.slice(0, 128)),
  };
}

function timestamp(clock: () => string): string {
  const value = clock();
  return value || new Date().toISOString();
}

function safeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function toFact(result: SearchResult, field: string): FreshFact | null {
  if (!safeHttpUrl(result.url)) return null;
  return {
    field,
    value: (result.snippet || result.title).slice(0, 4_000),
    source: {
      title: result.title.slice(0, 512),
      url: result.url.slice(0, 2_048),
      ...(result.domain ? { domain: result.domain.slice(0, 255) } : {}),
      ...(result.date ? { date: result.date.slice(0, 64) } : {}),
    },
  };
}

export function buildUnavailableFreshData(
  request: FreshDataRequest,
  clock: () => string = () => new Date().toISOString(),
): FreshData {
  const req = normalize(request);
  const attemptedAt = timestamp(clock);
  return {
    ...req,
    query: `${req.entity} ${req.fields.join(" ")}`.trim(),
    asOf: attemptedAt.slice(0, 10),
    attemptedAt,
    completedAt: attemptedAt,
    provider: "unconfigured",
    status: "degraded",
    degradationReason: "SEARCH_NOT_CONFIGURED",
    facts: [],
  };
}

export async function buildFreshData(
  search: SearchProvider,
  request: FreshDataRequest,
  clock: () => string = () => new Date().toISOString(),
): Promise<FreshData> {
  const req = normalize(request);
  const query = `${req.entity} ${req.fields.join(" ")}`.trim();
  const attemptedAt = timestamp(clock);
  try {
    const results = await search.search(query, { intent: "authoritative", maxResults: 6 });
    const facts = results
      .slice(0, 6)
      .map((result) => toFact(result, req.fields[0] ?? "latest"))
      .filter((fact): fact is FreshFact => fact !== null);
    const completedAt = timestamp(clock);
    return {
      ...req,
      query,
      asOf: completedAt.slice(0, 10),
      attemptedAt,
      completedAt,
      provider: search.name,
      status: facts.length > 0 ? "fresh" : "empty",
      degradationReason: null,
      facts,
    };
  } catch {
    const completedAt = timestamp(clock);
    return {
      ...req,
      query,
      asOf: completedAt.slice(0, 10),
      attemptedAt,
      completedAt,
      provider: search.name,
      status: "degraded",
      degradationReason: "SEARCH_FAILED",
      facts: [],
    };
  }
}

/** 把 facts 渲染为可直接拼进 LLM prompt 的「最新数据」文本块，附带引用来源。 */
export function freshFactsToContext(asOf: string, facts: FreshFact[]): string {
  if (!facts.length) return "";
  const lines = facts.map((f) => `- ${f.value} [来源: ${f.source.title} ${f.source.url}]`);
  return [`最新数据（截至 ${asOf}）：`, ...lines].join("\n");
}
