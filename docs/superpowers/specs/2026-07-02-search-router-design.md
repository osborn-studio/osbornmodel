# Design — Search Router for osbornmodel.com Research Skills

- **Status:** Approved design (brainstormed 2026-07-02; keys verified live)
- **Owner:** Osborn
- **Where:** `RE-Fund-AI/research-backend` (runs on the Mac, serves osbornmodel.com via tunnel)
- **Goal:** every search-needing skill/model on osbornmodel.com gets fresh, multi-source,
  authority-ranked web data — so reports carry "据 SEC / 交易所公告 / 官网, dated" citations and the
  site's conclusions become more persuasive.

## 1. Decided anchors

| Decision | Choice |
|---|---|
| Consumption shape | **Hybrid**: transparent default routing behind the existing `SearchProvider.search(query)` seam + optional `{intent}` hint. All 7 existing consumers (diligence, ic-memo, industry-chain, investor-tracking, ma-scan, pe-portfolio, dcf-extract) work with **zero changes**. |
| Ready providers | **Brave** (search key ✓ live-verified Web+News 200; answer key ✓ token accepted — Summarizer needs `summary=1` handshake) and **AnySearch** (key in `.env`). |
| Authoritative sources (v1) | **Re-rank + domain weighting** (sec.gov, cninfo.com.cn, hkexnews.hk, sse/szse, company IR), not direct APIs. Direct EDGAR/巨潮 connectors = v2. |
| LightRAG | **v1 stub only** — provider interface reserved, empty implementation; full graph-RAG research store = v2. |
| Fan-out policy | Sequential priority chain with fallback (primary → fallback on error/empty), **not** parallel fan-out. All results pass the authority re-ranker. |
| Keys | `BRAVE_SEARCH_API_KEY`, `BRAVE_ANSWER_API_KEY`, `ANYSEARCH_API_KEY` — already in gitignored `research-backend/.env` (never in code/git). Tavily kept as optional legacy source. |

## 2. Architecture

New directory `research-backend/src/providers/search/`:

```
search/
├── brave.ts          # BraveSearchProvider — modes: web | news | context
│                     #   web:  GET api.search.brave.com/res/v1/web/search
│                     #   news: GET api.search.brave.com/res/v1/news/search
│                     #   context: web search with summary=1 → summarizer key →
│                     #            GET /res/v1/summarizer/search (uses BRAVE_ANSWER_API_KEY)
├── anysearch.ts      # AnySearchProvider — fallback channel (ANYSEARCH_API_KEY)
├── authoritative.ts  # NOT a source: post-processor. Boosts + tags results from
│                     #   authoritative domains; emits sourceType.
├── lightrag.ts       # v1 STUB implementing the provider interface; returns [] with
│                     #   provider:"lightrag-stub". v2 swaps in the local research store.
└── router.ts         # SearchRouter implements SearchProvider:
                      #   classify intent → run priority chain → fallback → re-rank → dedupe
```

`config.ts`: `SEARCH_PROVIDER=router` activates it (existing `tavily`/`none` values keep working).
`router.ts` (the existing provider factory) gains a `case "router"`.

## 3. Interface (backward compatible)

```ts
// types.ts — SearchResult gains OPTIONAL metadata (existing fields untouched)
export interface SearchResult {
  title: string; url: string; snippet: string;
  sourceType?: "authoritative" | "news" | "web" | "context";  // NEW
  date?: string;      // NEW — published/crawled date when the source provides it
  domain?: string;    // NEW — hostname, e.g. "sec.gov"
  provider?: string;  // NEW — "brave-web" | "brave-news" | "brave-context" | "anysearch" | …
}

// SearchProvider.search gains an optional hint (default behavior unchanged)
search(query, opts?: { maxResults?: number; intent?: "news"|"authoritative"|"context"|"general" })
```

Skills that want control later pass `{intent:"news"}`; nobody is required to.

## 4. Routing table (authority-first)

| Intent (hint, else auto-classified) | Chain |
|---|---|
| `news` — query matches 最新/新闻/公告/动态/近期/this week/latest/breaking | Brave News → Brave Web → AnySearch |
| `authoritative` — 财报/年报/10-K/SEC/招股书/公告/IR/annual report/filing | Brave Web → AnySearch; re-ranker **must** run（**实现偏差·有意**：v1 未做「向查询追加权威域名提示」，实测重排已足以让 sec.gov 浮顶；查询改写留 v2） |
| `context` — caller explicitly wants model-ready context | Brave context mode (summary handshake) → fall back to Brave Web rich snippets |
| `general` (default) — macro/company/everything else | Brave Web → AnySearch |

Auto-classification is a small deterministic keyword/regex classifier (CN+EN), unit-tested; ambiguous
queries fall to `general`. Every chain's merged output passes:
1. **Authority re-ranker** — results whose domain ∈ authority list float to the top and get
   `sourceType:"authoritative"`. List (v1): `sec.gov, cninfo.com.cn, hkexnews.hk, sse.com.cn,
   szse.cn, hkex.com.hk, nasdaq.com, nyse.com` (fixed list; “config-extendable”= 编辑 `AUTHORITY_DOMAINS` 常量即可，非运行时配置; per-query company-IR domain detection is v2).
2. **Dedupe** — by normalized URL (strip tracking params), keep highest-ranked instance.
3. **Truncate** to `maxResults` (default 6, matching current callers).

Failure semantics: a provider erroring or returning 0 results triggers the next provider in the
chain; if the whole chain is empty, return `[]` (existing skills already tolerate empty search —
they degrade to LLM-only, never fabricate).

## 5. Deployment

- env: add `SEARCH_PROVIDER=router` (keys already present). Restart backend:
  `kill $(lsof -ti:8990)` (launchd respawns). osbornmodel.com picks it up through the tunnel —
  **no portal deploy needed**.
- Rollback = set `SEARCH_PROVIDER=tavily` and restart.

## 6. Testing (TDD)

- Unit (mock fetch): each provider (request shape, response mapping, error → throw), the intent
  classifier (CN/EN fixtures per intent), the authority re-ranker (boost + tag), dedupe, chain
  fallback (primary error → fallback called; both empty → `[]`).
- Contract: `SearchRouter` satisfies `SearchProvider`; a diligence-style caller passing
  `search(query)` with no opts gets `SearchResult[]` whose required fields are all present.
- Live smoke (opt-in, real keys): one query per chain; assert ≥1 result and that an
  `authoritative` query about "NVIDIA 10-K" surfaces sec.gov in the top 3.
- Existing suite (131 tests) must stay green.

## 7. Out of scope (v1)

Full LightRAG store (stub reserved); direct SEC/巨潮/交易所 APIs (re-rank covers v1; connectors v2);
parallel fan-out; per-skill intent tuning; portal UI changes (results flow into existing reports).
