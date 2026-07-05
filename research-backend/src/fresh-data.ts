// 为模型注入「最新数据」：用 authoritative 意图查实体，整理为带引用的 facts（失败非致命→空）。
import type { SearchProvider } from "./providers/types";

export interface FreshFact {
  field: string;
  value: string;
  source: { title: string; url: string; domain?: string; date?: string };
}

export interface FreshData {
  entity: string;
  asOf: string;
  facts: FreshFact[];
  notes?: string;
}

export async function buildFreshData(
  search: SearchProvider,
  req: { entity: string; fields: string[] },
  now: () => string = () => new Date().toISOString().slice(0, 10),
): Promise<FreshData> {
  const asOf = now();
  let results: any[] = [];
  try {
    results = await search.search(`${req.entity} ${req.fields.join(" ")}`.trim(), { intent: "authoritative", maxResults: 6 });
  } catch {
    results = [];
  }
  const facts: FreshFact[] = results.slice(0, 6).map((r) => ({
    field: req.fields[0] ?? "latest",
    value: r.snippet || r.title,
    source: { title: r.title, url: r.url, domain: r.domain, date: r.date },
  }));
  return { entity: req.entity, asOf, facts };
}

/**
 * 把 facts 渲染为可直接拼进 LLM prompt 的「最新数据」文本块，附带引用来源（供模型据实引用）。
 * facts 为空 → 返回空字符串（不注入无意义的空 block），保证纯函数、非致命。
 */
export function freshFactsToContext(asOf: string, facts: FreshFact[]): string {
  if (!facts.length) return "";
  const lines = facts.map((f) => `- ${f.value} [来源: ${f.source.title} ${f.source.url}]`);
  return [`最新数据（截至 ${asOf}）：`, ...lines].join("\n");
}
