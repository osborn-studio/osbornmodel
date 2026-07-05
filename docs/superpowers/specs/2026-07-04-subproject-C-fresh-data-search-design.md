# Sub-project C Design — Fresh-Data Search (搜索引擎能力)

- **Status:** Design (2026-07-04). Part of the [umbrella](2026-07-04-osbornmodel-platform-umbrella-design.md). Depends on **A** (identity/`usage` quota) + **B** (`ModelShell.freshData` slot). Parallel with **D**.
- **Goal:** kill the "model conclusions are stale" problem — add a keyless **DuckDuckGo** provider to the existing router, let models pull **fresh data before compute**, and give users a **search box**, all quota-metered per tier.

## 1. Baseline (already built)

`research-backend/src/providers/search/` already has a working **SearchRouter** (Brave web/news/context, AnySearch, SEC EDGAR, 巨潮, authority re-rank, FTS5 result cache; `SEARCH_PROVIDER=router`). Consumed only by the research skills. C **extends** it — no rebuild.

## 2. Three additions

### C1 · DuckDuckGo provider (keyless fallback)
`research-backend/src/providers/search/duckduckgo.ts` — `DuckDuckGoProvider implements SearchProvider`, no API key. Uses the DuckDuckGo HTML/lite endpoint (`https://html.duckduckgo.com/html/?q=…`, parse result anchors) or the instant-answer JSON API as a lighter path; maps to `SearchResult{title,url,snippet,provider:"duckduckgo",sourceType:"web"}`; `AbortSignal.timeout(30_000)`, non-2xx → throw, empty → `[]` (repo convention). Wired into the router's `general`/fallback chains **after** Brave/AnySearch (free, so last-resort before the FTS5 store). Unit-tested with mocked fetch like the other providers.

### C2 · Fresh-data pre-step for models
New backend endpoint `POST /fresh-data {entity, fields[]}` → runs authority-first router queries (price / latest financials / recent announcements) and returns **structured, cited facts**:
```jsonc
{ entity, asOf, facts: [{ field, value, source: {title,url,domain,date} }], notes }
```
The model compute paths (DCF/DC/signals — via the portal `/api/…` → backend) call `/fresh-data` **before** the LLM/deterministic compute and inject the cited facts into the model's input context, so outputs reflect current data instead of training-cutoff data. Each injected fact carries its citation through to the report (serves the umbrella's "persuasive, dated" goal). Fresh-data failure is non-fatal: model proceeds on user input (degrade, never fabricate).

### C3 · User-facing search box
- Portal route `app/search/page.tsx` + `POST /api/search {query, intent?}` → backend router → cited results rendered in a results panel.
- Also mounted into **`ModelShell.freshData`** (B's slot) as a compact "查最新数据" box on each model page.
- Every search result set is (a) counted against the user's quota (§3) and (b) handed to **D** for memory persistence (D owns the write; C just emits the event / calls D's ingest).

## 3. Per-tier quota (uses A's `usage` table)

`lib/access/quota.ts` (portal) — pure `checkQuota(usageRow, tier, limits)` + a server helper `consumeSearch(user)` that increments `usage.searches` for the current period and rejects past the tier cap:
| tier | daily searches |
|---|---|
| free | 20 |
| pro | 500 |
| admin | ∞ |
`/api/search` calls `consumeSearch` (429 + upsell message when exceeded). Pure `checkQuota` is unit-tested; the increment uses A's `usage` table (RLS: self-only) via an atomic upsert.

## 4. Architecture / data flow

```
model page ──/api/dcf──► portal route ──► backend: /fresh-data (router, authority-first)
                                              └─► cited facts injected into compute → report carries citations
user search box (ModelShell.freshData slot) ──/api/search──► consumeSearch(A.usage) ──► backend router ──► cited results
                                                                              └─► D.ingest(results)  (memory)
router chain (unchanged + DDG appended): news→[brave-news,web,anysearch,ddg] / authoritative→[edgar|cninfo,webHinted,web,anysearch,ddg] / general→[brave-web,anysearch,ddg,store]
```

## 5. Testing (TDD)

- DDG provider: request shape + HTML/JSON parse + error/empty (mocked fetch).
- `/fresh-data`: given mocked router results, returns structured cited facts; failure → empty facts, not throw.
- `checkQuota` pure: free at/over 20 → deny; pro under 500 → allow; admin ∞.
- `/api/search`: unauth 401; over-quota 429; ok → results + `usage.searches` incremented (mock Supabase).
- Router regression: existing 210 backend tests stay green; DDG added to chains without breaking fallback order.
- Live smoke (opt-in): DDG returns real results; a DCF run shows a fresh-data citation.

## 6. Out of scope (YAGNI)

No new paid search keys (DDG is free); no per-model quota (single search counter); no scheduled/background refresh (fresh-data is on-demand at compute time); search UI is functional, styled by B's design system.
