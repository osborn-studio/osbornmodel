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
  ddg?: SearchProvider; // Sub-project C：DuckDuckGo 免密钥兜底源，位于 anysearch 之后、store 之前
  store?: SearchProvider; // v2c：本地研究沉淀库，作为每条链的最后一道兜底
  sink?: (query: string, results: SearchResult[]) => void | Promise<unknown>; // v2c：实时源命中结果的写入回调（沉淀），从不影响返回
}

const STORE_LABEL = "research-store";

type Step = { label: string; run: (q: string, n: number) => Promise<SearchResult[]> };

// 查询含中文（CJK）→ 走巨潮；否则走 EDGAR（仅对 EN/US 查询有效）。
const CJK_RE = /[一-鿿]/;

export class SearchRouter implements SearchProvider {
  name = "router";

  constructor(private deps: SearchRouterDeps) {}

  private chains(intent: SearchIntent, query: string): Step[] {
    const { brave, anysearch, edgar, cninfo, ddg, store } = this.deps;
    const web: Step = { label: "brave-web", run: (q, n) => brave.searchWeb(q, n) };
    const news: Step = { label: "brave-news", run: (q, n) => brave.searchNews(q, n) };
    const context: Step = { label: "brave-context", run: (q, n) => brave.searchContext(q, n) };
    // 权威链首步做查询加权（追加披露类关键词），空结果回退原查询。
    const webHinted: Step = {
      label: "brave-web-hinted",
      run: (q, n) => brave.searchWeb(`${q} (年报 OR 公告 OR "annual report" OR filing)`, n),
    };
    const any: Step[] = anysearch ? [{ label: "anysearch", run: (q, n) => anysearch.search(q, { maxResults: n }) }] : [];
    // Sub-project C：DuckDuckGo 免密钥兜底，接在 anysearch 之后、store 之前，作为每条链倒数第二道防线。
    const ddgStep: Step[] = ddg ? [{ label: "duckduckgo", run: (q, n) => ddg.search(q, { maxResults: n }) }] : [];
    // v2c：本地研究沉淀库作为每条链的最后一道兜底，永远不抢占实时源，只在实时源全落空时兜底。
    const storeStep: Step[] = store ? [{ label: STORE_LABEL, run: (q, n) => store.search(q, { maxResults: n }) }] : [];
    switch (intent) {
      case "news": return [news, web, ...any, ...ddgStep, ...storeStep];
      case "authoritative": {
        // 直连权威源按查询语言选择：CJK → 巨潮；否则 → EDGAR。两者均可选（未配置时跳过，行为退化为 v2a）。
        const direct: Step[] = CJK_RE.test(query)
          ? (cninfo ? [{ label: "cninfo", run: (q, n) => cninfo.search(q, { maxResults: n }) }] : [])
          : (edgar ? [{ label: "edgar", run: (q, n) => edgar.search(q, { maxResults: n }) }] : []);
        return [...direct, webHinted, web, ...any, ...ddgStep, ...storeStep];
      }
      case "context": return [context, web, ...ddgStep, ...storeStep];
      default: return [web, ...any, ...ddgStep, ...storeStep];
    }
  }

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    const intent = opts?.intent ?? classifyIntent(query);
    const max = opts?.maxResults ?? 6;
    const steps = this.chains(intent, query);
    let results: SearchResult[] = [];
    let servedByStore = false;
    for (const step of steps) {
      try {
        results = await step.run(query, max);
        if (results.length > 0) {
          servedByStore = step.label === STORE_LABEL;
          break;
        }
      } catch {
        // provider 故障 → 静默落到下一级（spec §4 失败语义）
      }
    }
    if (results.length === 0) {
      // 全链无结果（含本地沉淀库）：仅此情况输出一次告警（单步降级保持静默）
      console.warn(`[router] 全链无结果 intent=${intent} steps=${steps.map((s) => s.label).join(">")}`);
    }
    // context 摘要固定置顶：重排只作用于非 context 结果
    const pinned = results.filter((r) => r.sourceType === "context");
    const rest = results.filter((r) => r.sourceType !== "context");
    const final = [...pinned, ...rerank(dedupe(rest))].slice(0, max);
    // 实时源命中 → 写入沉淀库（沉淀检索结果，绝不影响返回）；沉淀库自身命中不回写，避免自我摄入循环。
    if (final.length > 0 && !servedByStore && this.deps.sink) {
      try {
        await this.deps.sink(query, final);
      } catch {
        // sink 失败绝不影响搜索返回
      }
    }
    return final;
  }
}
