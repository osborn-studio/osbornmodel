// 搜索路由器（spec §4）：意图 → 优先级链（出错/空结果则下一个）→ 去重 → 权威重排 → 截断。
// context 意图下 AI 摘要（sourceType:"context"）固定置顶，权威重排只作用于其余结果。
import type { SearchIntent, SearchOpts, SearchProvider, SearchResult } from "../types";
import { dedupe, rerank } from "./authoritative";
import type { BraveSearchProvider } from "./brave";
import { classifyIntent } from "./intent";

export interface SearchRouterDeps {
  brave: BraveSearchProvider;
  anysearch?: SearchProvider;
  lightrag?: SearchProvider; // v1 未入链；预留
  edgar?: SearchProvider; // v2b：EN/US 直连权威源（SEC EDGAR 全文检索）
  cninfo?: SearchProvider; // v2b：CJK 直连权威源（巨潮资讯公告查询）
}

type Step = { label: string; run: (q: string, n: number) => Promise<SearchResult[]> };

// 查询含中文（CJK）→ 走巨潮；否则走 EDGAR（仅对 EN/US 查询有效）。
const CJK_RE = /[一-鿿]/;

export class SearchRouter implements SearchProvider {
  name = "router";

  constructor(private deps: SearchRouterDeps) {}

  private chains(intent: SearchIntent, query: string): Step[] {
    const { brave, anysearch, edgar, cninfo } = this.deps;
    const web: Step = { label: "brave-web", run: (q, n) => brave.searchWeb(q, n) };
    const news: Step = { label: "brave-news", run: (q, n) => brave.searchNews(q, n) };
    const context: Step = { label: "brave-context", run: (q, n) => brave.searchContext(q, n) };
    // 权威链首步做查询加权（追加披露类关键词），空结果回退原查询。
    const webHinted: Step = {
      label: "brave-web-hinted",
      run: (q, n) => brave.searchWeb(`${q} (年报 OR 公告 OR "annual report" OR filing)`, n),
    };
    const any: Step[] = anysearch ? [{ label: "anysearch", run: (q, n) => anysearch.search(q, { maxResults: n }) }] : [];
    switch (intent) {
      case "news": return [news, web, ...any];
      case "authoritative": {
        // 直连权威源按查询语言选择：CJK → 巨潮；否则 → EDGAR。两者均可选（未配置时跳过，行为退化为 v2a）。
        const direct: Step[] = CJK_RE.test(query)
          ? (cninfo ? [{ label: "cninfo", run: (q, n) => cninfo.search(q, { maxResults: n }) }] : [])
          : (edgar ? [{ label: "edgar", run: (q, n) => edgar.search(q, { maxResults: n }) }] : []);
        return [...direct, webHinted, web, ...any];
      }
      case "context": return [context, web];
      default: return [web, ...any];
    }
  }

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    const intent = opts?.intent ?? classifyIntent(query);
    const max = opts?.maxResults ?? 6;
    const steps = this.chains(intent, query);
    let results: SearchResult[] = [];
    for (const step of steps) {
      try {
        results = await step.run(query, max);
        if (results.length > 0) break;
      } catch {
        // provider 故障 → 静默落到下一级（spec §4 失败语义）
      }
    }
    if (results.length === 0) {
      // 全链无结果：仅此情况输出一次告警（单步降级保持静默）
      console.warn(`[router] 全链无结果 intent=${intent} steps=${steps.map((s) => s.label).join(">")}`);
    }
    // context 摘要固定置顶：重排只作用于非 context 结果
    const pinned = results.filter((r) => r.sourceType === "context");
    const rest = results.filter((r) => r.sourceType !== "context");
    return [...pinned, ...rerank(dedupe(rest))].slice(0, max);
  }
}
