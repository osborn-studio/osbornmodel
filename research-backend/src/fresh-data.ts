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
