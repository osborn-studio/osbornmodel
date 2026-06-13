import type { Citation, LlmProvider, SearchProvider, SearchResult } from "../providers/types";
import type { Entity } from "./entity";
import type { SectionPlan } from "./sections";

export interface SectionDraft {
  idx: number;
  title: string;
  draftMd: string;
  citations: Citation[];
  degraded: boolean;
}

const SYSTEM =
  "你是一名资深投资研究分析师，为投资决策撰写尽调报告章节。要求：以 Markdown 撰写；事实尽量给出来源；无法确认的信息明确标注「待核实」；不要编造数据。";

function dedupeCitations(list: Citation[]): Citation[] {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)));
}

function dedupeResults(list: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return list.filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)));
}

export async function draftSection(
  plan: SectionPlan,
  entity: Entity,
  primary: LlmProvider,
  search: SearchProvider | undefined,
): Promise<SectionDraft> {
  const intro = `研究对象：${entity.canonicalName}（${entity.summary}）\n章节：${plan.title}\n研究要点：\n${plan.brief}`;

  if (primary.generateWithSearch) {
    const { text, citations } = await primary.generateWithSearch({
      system: SYSTEM,
      prompt: `${intro}\n\n请联网检索后撰写本章节（500-900 字，Markdown，优先使用小标题与要点列表）。`,
    });
    return { idx: plan.idx, title: plan.title, draftMd: text, citations: dedupeCitations(citations), degraded: false };
  }

  const results: SearchResult[] = [];
  if (search) {
    for (const q of plan.queries.slice(0, 2)) {
      results.push(...(await search.search(q, { maxResults: 5 })));
    }
  }
  const unique = dedupeResults(results).slice(0, 8);
  const context = unique.map((r, i) => `[${i + 1}] ${r.title}（${r.url}）\n${r.snippet}`).join("\n\n");
  const text = await primary.generate({
    system: SYSTEM,
    prompt: `${intro}\n\n参考资料：\n${context || "（无检索结果，请基于公开常识谨慎撰写并大量标注「待核实」）"}\n\n请基于参考资料撰写本章节（500-900 字，Markdown），引用资料时标注 [编号]。`,
  });
  return {
    idx: plan.idx, title: plan.title, draftMd: text,
    citations: unique.map((r) => ({ title: r.title, url: r.url })), degraded: false,
  };
}
