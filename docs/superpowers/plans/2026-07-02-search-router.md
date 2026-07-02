# Search Router Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every search-needing skill on osbornmodel.com fresh, multi-source, authority-ranked web data via a `SearchRouter` that drops in behind the existing `SearchProvider` seam — zero changes to the 7 consumer skills.

**Architecture:** New `src/providers/search/` package: Brave (web/news/context modes), AnySearch (MCP JSON-RPC fallback), a pure authority re-ranker + dedupe, a deterministic intent classifier, a LightRAG stub, and a `SearchRouter` that runs intent-based priority chains with per-provider fallback. Activated by `SEARCH_PROVIDER=router`; rollback is `SEARCH_PROVIDER=tavily`.

**Tech Stack:** TypeScript (tsx runtime), vitest with injected `fetchFn` mocks (repo convention — see `tests/providers.test.ts`), zero new dependencies.

**Spec:** `docs/superpowers/specs/2026-07-02-search-router-design.md`. One structural deviation: the intent classifier lives in its own file `intent.ts` (testability) instead of inside `router.ts`; the router still owns classification behavior.

**Live-verified API facts (2026-07-02, do not re-derive):**
- Brave Web: `GET https://api.search.brave.com/res/v1/web/search?q=<q>&count=<n>`, header `X-Subscription-Token: <BRAVE_SEARCH_API_KEY>` → `{ web: { results: [{title,url,description,page_age?,age?}] } }` (HTTP 200 verified).
- Brave News: `GET https://api.search.brave.com/res/v1/news/search?q=<q>&count=<n>`, same header → `{ results: [{title,url,description,age?}] }` (HTTP 200 verified).
- Brave Summarizer: first `GET web/search?q=<q>&summary=1` → `{ summarizer: { key } }`; then `GET https://api.search.brave.com/res/v1/summarizer/search?key=<key>&entity_info=1` with header `X-Subscription-Token: <BRAVE_ANSWER_API_KEY>` → `{ summary: [...] }`. (Answer-key token accepted; 400 without a valid `key` param — expected.)
- AnySearch: `POST https://api.anysearch.com/mcp`, headers `Authorization: Bearer <ANYSEARCH_API_KEY>`, `Content-Type: application/json`, `Accept: application/json, text/event-stream`; body JSON-RPC 2.0 `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search","arguments":{"query":"...","max_results":N}}}` → `{ result: { content: [{ type:"text", text:"## Search Results…\n### 1. <title>\n- **URL**: <url>\n- <snippet>…" }] } }` (HTTP 200 verified live).
- Keys already in gitignored `research-backend/.env`: `BRAVE_SEARCH_API_KEY`, `BRAVE_ANSWER_API_KEY`, `ANYSEARCH_API_KEY`.

**Working dir for every command:** `/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend`

---

### Task 1: SearchResult metadata + SearchOpts (types)

**Files:**
- Modify: `src/providers/types.ts` (lines 6–10 `SearchResult`, line 25–28 `SearchProvider`)
- Test: `tests/search-types.test.ts` (new)

- [ ] **Step 1: Write the failing test**

```ts
// tests/search-types.test.ts
import { describe, expect, it } from "vitest";
import type { SearchProvider, SearchResult } from "../src/providers/types";

describe("search types", () => {
  it("SearchResult accepts optional metadata and stays backward compatible", () => {
    const legacy: SearchResult = { title: "t", url: "https://a", snippet: "s" };
    const rich: SearchResult = {
      title: "t", url: "https://sec.gov/x", snippet: "s",
      sourceType: "authoritative", date: "2026-07-01", domain: "sec.gov", provider: "brave-web",
    };
    expect(legacy.sourceType).toBeUndefined();
    expect(rich.sourceType).toBe("authoritative");
  });
  it("SearchProvider.search accepts an optional intent", async () => {
    const p: SearchProvider = {
      name: "fake",
      async search(_q, opts) {
        expect(opts?.intent).toBe("news");
        return [];
      },
    };
    await p.search("q", { intent: "news", maxResults: 3 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node_modules/.bin/vitest run tests/search-types.test.ts`
Expected: FAIL — TS errors: `sourceType` does not exist on `SearchResult`; `intent` not in opts type.

- [ ] **Step 3: Extend the types (minimal)**

In `src/providers/types.ts`, replace the existing `SearchResult` block and the `SearchProvider.search` signature:

```ts
export type SearchIntent = "news" | "authoritative" | "context" | "general";

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  /** 结果分类：权威源/新闻/普通网页/模型上下文（router 填充，旧 provider 可不填） */
  sourceType?: "authoritative" | "news" | "web" | "context";
  /** 来源发布/抓取日期（源提供时才有） */
  date?: string;
  /** 结果域名，如 "sec.gov" */
  domain?: string;
  /** 产出该结果的 provider，如 "brave-web" */
  provider?: string;
}

export interface SearchOpts {
  maxResults?: number;
  /** 路由意图提示；缺省时 router 自动分类 */
  intent?: SearchIntent;
}
```

and change the interface method to:

```ts
export interface SearchProvider {
  name: string;
  search(query: string, opts?: SearchOpts): Promise<SearchResult[]>;
}
```

- [ ] **Step 4: Run test + full suite to verify green (no consumer breaks — all fields optional)**

Run: `node_modules/.bin/vitest run && node_modules/.bin/tsc --noEmit`
Expected: all tests PASS (131 existing + 2 new), tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/providers/types.ts tests/search-types.test.ts
git commit -m "feat(search): SearchResult metadata (sourceType/date/domain/provider) + intent opt"
```

---

### Task 2: Config — search keys + router validation

**Files:**
- Modify: `src/config.ts` (Config.search at line ~16 and its loading/validation at ~40 & ~47)
- Test: `tests/config.test.ts` (append cases)

- [ ] **Step 1: Write the failing tests** (append to `tests/config.test.ts`)

```ts
it("router provider 读取 Brave/AnySearch keys", () => {
  const c = loadConfig({
    ...base, SEARCH_PROVIDER: "router",
    BRAVE_SEARCH_API_KEY: "bs", BRAVE_ANSWER_API_KEY: "ba", ANYSEARCH_API_KEY: "as",
  });
  expect(c.search).toMatchObject({
    provider: "router", braveSearchKey: "bs", braveAnswerKey: "ba", anysearchKey: "as",
  });
});
it("router 需要 BRAVE_SEARCH_API_KEY", () => {
  expect(() => loadConfig({ ...base, SEARCH_PROVIDER: "router" })).toThrow(/BRAVE_SEARCH_API_KEY/);
});
it("router 的 answer/anysearch key 可缺省（降级链容忍）", () => {
  const c = loadConfig({ ...base, SEARCH_PROVIDER: "router", BRAVE_SEARCH_API_KEY: "bs" });
  expect(c.search.braveAnswerKey).toBe("");
  expect(c.search.anysearchKey).toBe("");
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/config.test.ts`
Expected: FAIL — `braveSearchKey` missing from config shape / no such validation.

- [ ] **Step 3: Implement**

In `src/config.ts` replace the `search` line of the `Config` interface with a named type and extend loading + validation:

```ts
export interface SearchConfig {
  provider: string;
  apiKey: string;          // legacy (tavily)
  braveSearchKey: string;
  braveAnswerKey: string;
  anysearchKey: string;
}
```

`Config.search: SearchConfig;` — in `loadConfig`:

```ts
search: {
  provider: env.SEARCH_PROVIDER ?? "none",
  apiKey: env.SEARCH_API_KEY ?? "",
  braveSearchKey: env.BRAVE_SEARCH_API_KEY ?? "",
  braveAnswerKey: env.BRAVE_ANSWER_API_KEY ?? "",
  anysearchKey: env.ANYSEARCH_API_KEY ?? "",
},
```

and after the existing tavily validation add:

```ts
if (cfg.search.provider === "router" && !cfg.search.braveSearchKey) {
  throw new Error("SEARCH_PROVIDER=router 需要 BRAVE_SEARCH_API_KEY（answer/anysearch key 可选）");
}
```

Note: the existing check `if (!["none","mock"].includes(...) && !cfg.search.apiKey)` must exempt `router` — change its condition to `!["none", "mock", "router"].includes(cfg.search.provider)`.

- [ ] **Step 4: Verify green**

Run: `node_modules/.bin/vitest run tests/config.test.ts tests/providers.test.ts && node_modules/.bin/tsc --noEmit`
Expected: PASS. (`tests/providers.test.ts` passes object literals `{provider, apiKey}` to `buildSearch` — Task 9 keeps that signature compatible; nothing breaks here.)

- [ ] **Step 5: Commit**

```bash
git add src/config.ts tests/config.test.ts
git commit -m "feat(search): config keys for router (brave search/answer, anysearch) + validation"
```

---

### Task 3: Authority re-ranker + dedupe (pure)

**Files:**
- Create: `src/providers/search/authoritative.ts`
- Test: `tests/search-authoritative.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/search-authoritative.test.ts
import { describe, expect, it } from "vitest";
import { dedupe, hostnameOf, isAuthoritative, rerank } from "../src/providers/search/authoritative";
import type { SearchResult } from "../src/providers/types";

const r = (url: string, title = url): SearchResult => ({ title, url, snippet: "" });

describe("hostnameOf", () => {
  it("提取主机名并去 www", () => {
    expect(hostnameOf("https://www.sec.gov/x?a=1")).toBe("sec.gov");
    expect(hostnameOf("not a url")).toBe("");
  });
});

describe("isAuthoritative", () => {
  it("命中权威域名（含子域）", () => {
    expect(isAuthoritative("sec.gov")).toBe(true);
    expect(isAuthoritative("filings.sec.gov")).toBe(true);
    expect(isAuthoritative("www.cninfo.com.cn")).toBe(true);
    expect(isAuthoritative("example.com")).toBe(false);
    expect(isAuthoritative("notsec.gov.example.com")).toBe(false);
  });
});

describe("rerank", () => {
  it("权威源浮顶、打 tag、非权威保持相对顺序", () => {
    const out = rerank([r("https://blog.example.com/a"), r("https://sec.gov/10k"), r("https://news.example.com/b")]);
    expect(out[0].url).toBe("https://sec.gov/10k");
    expect(out[0].sourceType).toBe("authoritative");
    expect(out[0].domain).toBe("sec.gov");
    expect(out.map((x) => x.url).slice(1)).toEqual(["https://blog.example.com/a", "https://news.example.com/b"]);
    expect(out[1].sourceType).toBeUndefined(); // 不覆盖非权威结果的既有分类
  });
});

describe("dedupe", () => {
  it("按归一化 URL 去重（去 hash 与 utm_*），保留先出现的", () => {
    const out = dedupe([
      r("https://a.com/p?utm_source=x&id=1", "first"),
      r("https://a.com/p?id=1#frag", "dup"),
      r("https://a.com/q", "other"),
    ]);
    expect(out.map((x) => x.title)).toEqual(["first", "other"]);
  });
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/search-authoritative.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```ts
// src/providers/search/authoritative.ts
// 权威源后处理器（非搜索源）：权威域名浮顶 + 打 sourceType/domain 标；URL 归一化去重。
import type { SearchResult } from "../types";

export const AUTHORITY_DOMAINS = [
  "sec.gov", "cninfo.com.cn", "hkexnews.hk", "sse.com.cn",
  "szse.cn", "hkex.com.hk", "nasdaq.com", "nyse.com",
];

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function isAuthoritative(domain: string): boolean {
  const d = domain.replace(/^www\./, "");
  return AUTHORITY_DOMAINS.some((a) => d === a || d.endsWith(`.${a}`));
}

/** 权威结果浮顶（稳定排序：两段内部保持原相对顺序），并给权威结果补 sourceType/domain。 */
export function rerank(results: SearchResult[]): SearchResult[] {
  const auth: SearchResult[] = [];
  const rest: SearchResult[] = [];
  for (const r of results) {
    const domain = r.domain ?? hostnameOf(r.url);
    if (isAuthoritative(domain)) auth.push({ ...r, sourceType: "authoritative", domain });
    else rest.push(r);
  }
  return [...auth, ...rest];
}

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_")) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

/** 归一化 URL 去重，保留最先出现（即排名最高）的一条。 */
export function dedupe(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((r) => {
    const key = normalizeUrl(r.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
```

- [ ] **Step 4: Verify green**

Run: `node_modules/.bin/vitest run tests/search-authoritative.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/providers/search/authoritative.ts tests/search-authoritative.test.ts
git commit -m "feat(search): authority re-ranker + URL-normalizing dedupe"
```

---

### Task 4: Intent classifier (pure)

**Files:**
- Create: `src/providers/search/intent.ts`
- Test: `tests/search-intent.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/search-intent.test.ts
import { describe, expect, it } from "vitest";
import { classifyIntent } from "../src/providers/search/intent";

describe("classifyIntent", () => {
  it.each([
    ["宁德时代 最新 动态", "news"],
    ["特斯拉 本周新闻", "news"],
    ["NVIDIA latest breaking news", "news"],
    ["贵州茅台 2025 年报 公告", "authoritative"],
    ["Apple 10-K filing", "authoritative"],
    ["比亚迪 招股书", "authoritative"],
    ["Tesla SEC annual report", "authoritative"],
    ["数据中心 行业 市场规模", "general"],
    ["macro outlook china GDP", "general"],
  ] as const)("%s → %s", (q, expected) => {
    expect(classifyIntent(q)).toBe(expected);
  });
  it("权威优先于新闻（两者都命中时）", () => {
    expect(classifyIntent("茅台 最新 年报 公告")).toBe("authoritative");
  });
  it("永不自动判 context（仅显式）", () => {
    expect(classifyIntent("给模型的研究上下文")).not.toBe("context");
  });
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/search-intent.test.ts` — Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
// src/providers/search/intent.ts
// 确定性意图分类（CN+EN 关键词）。权威 > 新闻 > 一般；context 永不自动判（仅调用方显式传入）。
import type { SearchIntent } from "../types";

const AUTHORITATIVE_RE =
  /财报|年报|季报|中报|招股书|公告|监管|证监会|交易所|10-K|10-Q|8-K|20-F|6-K|prospectus|filing|annual report|quarterly report|earnings report|\bSEC\b|\bIR\b/i;
const NEWS_RE = /最新|新闻|动态|近期|今日|本周|快讯|breaking|latest|this week|today'?s|recent news|\bnews\b/i;

export function classifyIntent(query: string): SearchIntent {
  if (AUTHORITATIVE_RE.test(query)) return "authoritative";
  if (NEWS_RE.test(query)) return "news";
  return "general";
}
```

- [ ] **Step 4: Verify green**

Run: `node_modules/.bin/vitest run tests/search-intent.test.ts` — Expected: PASS (11 tests).

- [ ] **Step 5: Commit**

```bash
git add src/providers/search/intent.ts tests/search-intent.test.ts
git commit -m "feat(search): deterministic CN/EN intent classifier (authoritative > news > general)"
```

---

### Task 5: BraveSearchProvider — web + news modes

**Files:**
- Create: `src/providers/search/brave.ts`
- Test: `tests/search-brave.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/search-brave.test.ts
import { describe, expect, it } from "vitest";
import { BraveSearchProvider } from "../src/providers/search/brave";

type FetchFn = typeof globalThis.fetch;
const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("BraveSearchProvider.searchWeb", () => {
  it("请求 web/search 带 token，映射 title/url/snippet/date/domain/provider", async () => {
    const fetchFn: FetchFn = async (url, init) => {
      const u = String(url);
      expect(u).toContain("api.search.brave.com/res/v1/web/search");
      expect(u).toContain("q=NVIDIA");
      expect(u).toContain("count=3");
      expect((init!.headers as Record<string, string>)["X-Subscription-Token"]).toBe("sk");
      return jsonRes({ web: { results: [
        { title: "T1", url: "https://www.sec.gov/a", description: "D1", page_age: "2026-07-01" },
        { title: "T2", url: "https://b.com/x", description: "D2" },
      ] } });
    };
    const p = new BraveSearchProvider("sk", "ak", fetchFn);
    const out = await p.searchWeb("NVIDIA", 3);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      title: "T1", url: "https://www.sec.gov/a", snippet: "D1",
      date: "2026-07-01", domain: "sec.gov", provider: "brave-web", sourceType: "web",
    });
  });
  it("非 2xx 抛错", async () => {
    const p = new BraveSearchProvider("sk", "", async () => new Response("nope", { status: 429 }));
    await expect(p.searchWeb("q", 3)).rejects.toThrow(/brave-web 429/);
  });
});

describe("BraveSearchProvider.searchNews", () => {
  it("请求 news/search，sourceType=news", async () => {
    const fetchFn: FetchFn = async (url) => {
      expect(String(url)).toContain("/res/v1/news/search");
      return jsonRes({ results: [{ title: "N", url: "https://n.com/1", description: "nd", age: "2 hours ago" }] });
    };
    const p = new BraveSearchProvider("sk", "", fetchFn);
    const out = await p.searchNews("宁德时代", 5);
    expect(out[0]).toMatchObject({ title: "N", snippet: "nd", sourceType: "news", provider: "brave-news", date: "2 hours ago" });
  });
});

describe("SearchProvider 合同", () => {
  it("search() 默认走 web 模式", async () => {
    const fetchFn: FetchFn = async (url) => {
      expect(String(url)).toContain("/web/search");
      return jsonRes({ web: { results: [] } });
    };
    const p = new BraveSearchProvider("sk", "", fetchFn);
    expect(await p.search("q")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/search-brave.test.ts` — Expected: FAIL, module not found.

- [ ] **Step 3: Implement (web + news only; context 模式 Task 6)**

```ts
// src/providers/search/brave.ts
// Brave Search API 源：web / news / context 三模式。
// web/news 用 BRAVE_SEARCH_API_KEY；context（Summarizer 握手）额外用 BRAVE_ANSWER_API_KEY。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";

type FetchFn = typeof globalThis.fetch;
const BASE = "https://api.search.brave.com/res/v1";

interface BraveWebItem { title?: string; url: string; description?: string; page_age?: string; age?: string }

export class BraveSearchProvider implements SearchProvider {
  name = "brave";

  constructor(
    private searchKey: string,
    private answerKey: string = "",
    private fetchFn: FetchFn = globalThis.fetch,
  ) {}

  private async get(path: string, params: Record<string, string>, key: string, label: string): Promise<unknown> {
    const qs = new URLSearchParams(params).toString();
    const res = await this.fetchFn(`${BASE}${path}?${qs}`, {
      headers: { Accept: "application/json", "X-Subscription-Token": key },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`${label} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.json();
  }

  private mapItems(items: BraveWebItem[], provider: string, sourceType: SearchResult["sourceType"]): SearchResult[] {
    return items.map((r) => ({
      title: r.title ?? r.url,
      url: r.url,
      snippet: r.description ?? "",
      sourceType,
      date: r.page_age ?? r.age,
      domain: hostnameOf(r.url),
      provider,
    }));
  }

  async searchWeb(query: string, count: number): Promise<SearchResult[]> {
    const data = (await this.get("/web/search", { q: query, count: String(count) }, this.searchKey, "brave-web")) as {
      web?: { results?: BraveWebItem[] };
    };
    return this.mapItems(data.web?.results ?? [], "brave-web", "web");
  }

  async searchNews(query: string, count: number): Promise<SearchResult[]> {
    const data = (await this.get("/news/search", { q: query, count: String(count) }, this.searchKey, "brave-news")) as {
      results?: BraveWebItem[];
    };
    return this.mapItems(data.results ?? [], "brave-news", "news");
  }

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    return this.searchWeb(query, opts?.maxResults ?? 5);
  }
}
```

- [ ] **Step 4: Verify green**

Run: `node_modules/.bin/vitest run tests/search-brave.test.ts` — Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/providers/search/brave.ts tests/search-brave.test.ts
git commit -m "feat(search): BraveSearchProvider web + news modes"
```

---

### Task 6: Brave context mode (Summarizer handshake, fallback to web)

**Files:**
- Modify: `src/providers/search/brave.ts` (add `searchContext`)
- Test: `tests/search-brave.test.ts` (append)

- [ ] **Step 1: Write the failing tests** (append to `tests/search-brave.test.ts`)

```ts
describe("BraveSearchProvider.searchContext", () => {
  const jsonRes2 = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

  it("summary=1 握手 → summarizer/search（answer key）→ 汇总为 context 结果 + 附 web 结果", async () => {
    const calls: string[] = [];
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("/web/search")) {
        expect(u).toContain("summary=1");
        expect((init!.headers as Record<string, string>)["X-Subscription-Token"]).toBe("sk");
        return jsonRes2({ summarizer: { key: "SKEY" }, web: { results: [{ title: "W", url: "https://w.com/1", description: "wd" }] } });
      }
      expect(u).toContain("/summarizer/search");
      expect(u).toContain("key=SKEY");
      expect((init!.headers as Record<string, string>)["X-Subscription-Token"]).toBe("ak");
      return jsonRes2({ summary: [{ type: "token", data: "AI 摘要正文。" }] });
    }) as typeof globalThis.fetch;

    const p = new BraveSearchProvider("sk", "ak", fetchFn);
    const out = await p.searchContext("宁德时代 研究", 4);
    expect(out[0]).toMatchObject({ sourceType: "context", provider: "brave-context" });
    expect(out[0].snippet).toContain("AI 摘要正文");
    expect(out[1]).toMatchObject({ title: "W", provider: "brave-web" });
    expect(calls).toHaveLength(2);
  });

  it("无 summarizer key（或无 answer key）→ 降级为纯 web 结果", async () => {
    const fetchFn = (async () =>
      jsonRes2({ web: { results: [{ title: "W", url: "https://w.com/1", description: "wd" }] } })) as typeof globalThis.fetch;
    const p = new BraveSearchProvider("sk", "", fetchFn);
    const out = await p.searchContext("q", 4);
    expect(out).toHaveLength(1);
    expect(out[0].provider).toBe("brave-web");
  });
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/search-brave.test.ts` — Expected: FAIL — `searchContext` not a function.

- [ ] **Step 3: Implement** (add method to `BraveSearchProvider`)

```ts
  /** context 模式：web search(summary=1) 换 summarizer key → 拉 AI 摘要；失败/缺 key 降级纯 web。 */
  async searchContext(query: string, count: number): Promise<SearchResult[]> {
    const data = (await this.get(
      "/web/search",
      { q: query, count: String(count), summary: "1" },
      this.searchKey,
      "brave-web",
    )) as { summarizer?: { key?: string }; web?: { results?: BraveWebItem[] } };
    const webResults = this.mapItems(data.web?.results ?? [], "brave-web", "web");
    const skey = data.summarizer?.key;
    if (!skey || !this.answerKey) return webResults;
    try {
      const sum = (await this.get(
        "/summarizer/search",
        { key: skey, entity_info: "1" },
        this.answerKey,
        "brave-context",
      )) as { summary?: Array<{ data?: unknown }> };
      const text = (sum.summary ?? [])
        .map((t) => (typeof t.data === "string" ? t.data : ""))
        .join("")
        .trim();
      if (!text) return webResults;
      const context: SearchResult = {
        title: `Brave AI Summary: ${query}`,
        url: "https://search.brave.com/",
        snippet: text,
        sourceType: "context",
        provider: "brave-context",
      };
      return [context, ...webResults];
    } catch {
      return webResults; // summarizer 失败不阻断
    }
  }
```

- [ ] **Step 4: Verify green**

Run: `node_modules/.bin/vitest run tests/search-brave.test.ts` — Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/providers/search/brave.ts tests/search-brave.test.ts
git commit -m "feat(search): Brave context mode via Summarizer handshake with web fallback"
```

---

### Task 7: AnySearchProvider (MCP JSON-RPC fallback channel)

**Files:**
- Create: `src/providers/search/anysearch.ts`
- Test: `tests/search-anysearch.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/search-anysearch.test.ts
import { describe, expect, it } from "vitest";
import { AnySearchProvider, parseAnySearchText } from "../src/providers/search/anysearch";

const MD = `## Search Results (2 results, 1789ms)

### 1. NVIDIA Announces Financial Results
- **URL**: https://investor.nvidia.com/news/x.aspx
- Record revenue of $81.6 billion, up 85% from a year ago...

### 2. NVIDIA Revenue 2012-2026 | NVDA
- **URL**: https://www.macrotrends.net/stocks/charts/NVDA/nvidia/revenue
- NVIDIA revenue for the twelve months ending April 30, 2026 was $253.491B...
`;

describe("parseAnySearchText", () => {
  it("解析 markdown 结果块为 SearchResult[]", () => {
    const out = parseAnySearchText(MD);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      title: "NVIDIA Announces Financial Results",
      url: "https://investor.nvidia.com/news/x.aspx",
      provider: "anysearch",
      sourceType: "web",
      domain: "investor.nvidia.com",
    });
    expect(out[0].snippet).toContain("Record revenue");
  });
  it("空/不匹配文本 → []", () => {
    expect(parseAnySearchText("nothing here")).toEqual([]);
  });
});

describe("AnySearchProvider.search", () => {
  it("POST JSON-RPC tools/call name=search，Bearer 头，解析 content[0].text", async () => {
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.anysearch.com/mcp");
      const h = init!.headers as Record<string, string>;
      expect(h.Authorization).toBe("Bearer ak");
      expect(h.Accept).toContain("application/json");
      const body = JSON.parse(String(init!.body));
      expect(body.method).toBe("tools/call");
      expect(body.params.name).toBe("search");
      expect(body.params.arguments).toEqual({ query: "NVIDIA revenue", max_results: 4 });
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: MD }] } }), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }) as typeof globalThis.fetch;
    const p = new AnySearchProvider("ak", fetchFn);
    const out = await p.search("NVIDIA revenue", { maxResults: 4 });
    expect(out).toHaveLength(2);
  });
  it("非 2xx 抛错", async () => {
    const p = new AnySearchProvider("ak", (async () => new Response("x", { status: 500 })) as typeof globalThis.fetch);
    await expect(p.search("q")).rejects.toThrow(/anysearch 500/);
  });
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/search-anysearch.test.ts` — Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
// src/providers/search/anysearch.ts
// AnySearch 备用通道：MCP JSON-RPC 2.0（tools/call name="search"）。
// 响应为 markdown 文本（### N. Title / **URL**: ... / snippet 行），此处解析回结构化结果。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";

type FetchFn = typeof globalThis.fetch;

const BLOCK_RE = /###\s*\d+\.\s*(.+)\n-\s*\*\*URL\*\*:\s*(\S+)\n-?\s*([\s\S]*?)(?=\n###\s*\d+\.|\s*$)/g;

export function parseAnySearchText(text: string): SearchResult[] {
  const out: SearchResult[] = [];
  for (const m of text.matchAll(BLOCK_RE)) {
    const [, title, url, snippet] = m;
    out.push({
      title: title.trim(),
      url,
      snippet: snippet.trim(),
      sourceType: "web",
      domain: hostnameOf(url),
      provider: "anysearch",
    });
  }
  return out;
}

export class AnySearchProvider implements SearchProvider {
  name = "anysearch";

  constructor(
    private apiKey: string,
    private fetchFn: FetchFn = globalThis.fetch,
    private endpoint = "https://api.anysearch.com/mcp",
  ) {}

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    const res = await this.fetchFn(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "search", arguments: { query, max_results: opts?.maxResults ?? 5 } },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`anysearch ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const raw = await res.text();
    // 服务端可能按 SSE 返回（data: 行）；两种都容忍。
    const jsonText = raw.trimStart().startsWith("data:")
      ? raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("")
      : raw;
    const data = JSON.parse(jsonText) as { result?: { content?: Array<{ text?: string }> } };
    return parseAnySearchText(data.result?.content?.[0]?.text ?? "");
  }
}
```

- [ ] **Step 4: Verify green**

Run: `node_modules/.bin/vitest run tests/search-anysearch.test.ts` — Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/providers/search/anysearch.ts tests/search-anysearch.test.ts
git commit -m "feat(search): AnySearch MCP JSON-RPC provider (fallback channel)"
```

---

### Task 8: LightRAG stub

**Files:**
- Create: `src/providers/search/lightrag.ts`
- Test: `tests/search-lightrag.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/search-lightrag.test.ts
import { describe, expect, it } from "vitest";
import { LightRagStubProvider } from "../src/providers/search/lightrag";

describe("LightRagStubProvider", () => {
  it("v1 占位：实现 SearchProvider 且恒返回 []", async () => {
    const p = new LightRagStubProvider();
    expect(p.name).toBe("lightrag-stub");
    expect(await p.search("任何查询")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify FAIL** — `node_modules/.bin/vitest run tests/search-lightrag.test.ts`

- [ ] **Step 3: Implement**

```ts
// src/providers/search/lightrag.ts
// v1 占位：本地 LightRAG 研究库的接口预留。v2 换成真实 graph-RAG 存取（spec §7）。
import type { SearchProvider, SearchResult } from "../types";

export class LightRagStubProvider implements SearchProvider {
  name = "lightrag-stub";
  async search(): Promise<SearchResult[]> {
    return [];
  }
}
```

- [ ] **Step 4: Verify green** — `node_modules/.bin/vitest run tests/search-lightrag.test.ts` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/providers/search/lightrag.ts tests/search-lightrag.test.ts
git commit -m "feat(search): LightRAG stub provider (v2 interface reservation)"
```

---

### Task 9: SearchRouter — chains, fallback, post-processing

**Files:**
- Create: `src/providers/search/router.ts`
- Test: `tests/search-router.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/search-router.test.ts
import { describe, expect, it } from "vitest";
import { SearchRouter } from "../src/providers/search/router";
import type { SearchProvider, SearchResult } from "../src/providers/types";
import { BraveSearchProvider } from "../src/providers/search/brave";

const r = (url: string, extra: Partial<SearchResult> = {}): SearchResult => ({ title: url, url, snippet: "", ...extra });

/** 造一个可编程的 Brave 假体：按模式记录调用并返回预设。 */
function fakeBrave(impl: Partial<Record<"web" | "news" | "context", () => Promise<SearchResult[]>>>, calls: string[]) {
  const b = Object.create(BraveSearchProvider.prototype) as BraveSearchProvider;
  (b as unknown as { searchWeb: unknown }).searchWeb = async () => { calls.push("web"); return impl.web ? impl.web() : []; };
  (b as unknown as { searchNews: unknown }).searchNews = async () => { calls.push("news"); return impl.news ? impl.news() : []; };
  (b as unknown as { searchContext: unknown }).searchContext = async () => { calls.push("context"); return impl.context ? impl.context() : []; };
  return b;
}
const fakeAny = (results: SearchResult[], calls: string[], fail = false): SearchProvider => ({
  name: "anysearch",
  async search() { calls.push("anysearch"); if (fail) throw new Error("down"); return results; },
});

describe("SearchRouter 链路", () => {
  it("news intent：Brave News 优先", async () => {
    const calls: string[] = [];
    const router = new SearchRouter({ brave: fakeBrave({ news: async () => [r("https://n.com/1", { sourceType: "news" })] }, calls) });
    const out = await router.search("宁德时代 最新新闻");
    expect(calls).toEqual(["news"]);
    expect(out[0].sourceType).toBe("news");
  });

  it("news 为空 → 落到 web；web 抛错 → 落到 anysearch", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ news: async () => [], web: async () => { throw new Error("brave down"); } }, calls);
    const router = new SearchRouter({ brave, anysearch: fakeAny([r("https://a.com/1")], calls) });
    const out = await router.search("特斯拉 最新动态");
    expect(calls).toEqual(["news", "web", "anysearch"]);
    expect(out).toHaveLength(1);
  });

  it("authoritative intent：结果过权威重排（sec.gov 浮顶）", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ web: async () => [r("https://blog.com/a"), r("https://sec.gov/10k")] }, calls);
    const router = new SearchRouter({ brave });
    const out = await router.search("Apple 10-K filing");
    expect(calls).toEqual(["web"]);
    expect(out[0].domain).toBe("sec.gov");
    expect(out[0].sourceType).toBe("authoritative");
  });

  it("显式 intent 覆盖自动分类；context 走 searchContext", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({ context: async () => [r("https://search.brave.com/", { sourceType: "context" })] }, calls);
    const router = new SearchRouter({ brave });
    const out = await router.search("随便什么", { intent: "context" });
    expect(calls).toEqual(["context"]);
    expect(out[0].sourceType).toBe("context");
  });

  it("去重 + maxResults 截断（默认 6）", async () => {
    const calls: string[] = [];
    const many = Array.from({ length: 10 }, (_, i) => r(`https://x.com/${i % 8}`)); // 8 唯一
    const brave = fakeBrave({ web: async () => many }, calls);
    const out = await new SearchRouter({ brave }).search("宏观 经济");
    expect(out).toHaveLength(6);
  });

  it("全链空 → []（不抛错，skill 降级为 LLM-only）", async () => {
    const calls: string[] = [];
    const brave = fakeBrave({}, calls);
    const router = new SearchRouter({ brave, anysearch: fakeAny([], calls, true) });
    expect(await router.search("nothing")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/search-router.test.ts` — Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

```ts
// src/providers/search/router.ts
// 搜索路由器（spec §4）：意图 → 优先级链（出错/空结果则下一个）→ 去重 → 权威重排 → 截断。
import type { SearchIntent, SearchOpts, SearchProvider, SearchResult } from "../types";
import { dedupe, rerank } from "./authoritative";
import type { BraveSearchProvider } from "./brave";
import { classifyIntent } from "./intent";

export interface SearchRouterDeps {
  brave: BraveSearchProvider;
  anysearch?: SearchProvider;
  lightrag?: SearchProvider; // v1 未入链；预留
}

type Step = { label: string; run: (q: string, n: number) => Promise<SearchResult[]> };

export class SearchRouter implements SearchProvider {
  name = "router";

  constructor(private deps: SearchRouterDeps) {}

  private chains(intent: SearchIntent): Step[] {
    const { brave, anysearch } = this.deps;
    const web: Step = { label: "brave-web", run: (q, n) => brave.searchWeb(q, n) };
    const news: Step = { label: "brave-news", run: (q, n) => brave.searchNews(q, n) };
    const context: Step = { label: "brave-context", run: (q, n) => brave.searchContext(q, n) };
    const any: Step[] = anysearch ? [{ label: "anysearch", run: (q, n) => anysearch.search(q, { maxResults: n }) }] : [];
    switch (intent) {
      case "news": return [news, web, ...any];
      case "authoritative": return [web, ...any];
      case "context": return [context, web];
      default: return [web, ...any];
    }
  }

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    const intent = opts?.intent ?? classifyIntent(query);
    const max = opts?.maxResults ?? 6;
    let results: SearchResult[] = [];
    for (const step of this.chains(intent)) {
      try {
        results = await step.run(query, max);
        if (results.length > 0) break;
      } catch {
        // provider 故障 → 静默落到下一级（spec §4 失败语义）
      }
    }
    return rerank(dedupe(results)).slice(0, max);
  }
}
```

- [ ] **Step 4: Verify green**

Run: `node_modules/.bin/vitest run tests/search-router.test.ts` — Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/providers/search/router.ts tests/search-router.test.ts
git commit -m "feat(search): SearchRouter with intent chains, fallback, dedupe + authority rerank"
```

---

### Task 10: Factory wiring + live smoke + deploy

**Files:**
- Modify: `src/providers/router.ts` (add `case "router"` to `buildSearch`)
- Modify: `tests/providers.test.ts` (append factory case)
- Create: `scripts/smoke-search.mjs` (opt-in live smoke)
- Modify: `.env` (append `SEARCH_PROVIDER=router` — NOT committed; file is gitignored)

- [ ] **Step 1: Write the failing factory test** (append to `tests/providers.test.ts`)

```ts
it("buildSearch router：需要 braveSearchKey，anysearch 可选", () => {
  const router = buildSearch({
    provider: "router", apiKey: "", braveSearchKey: "bs", braveAnswerKey: "", anysearchKey: "",
  });
  expect(router!.name).toBe("router");
  expect(() => buildSearch({ provider: "router", apiKey: "" })).toThrow(/BRAVE_SEARCH_API_KEY/);
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `node_modules/.bin/vitest run tests/providers.test.ts` — Expected: FAIL — `未知搜索 provider: router`.

- [ ] **Step 3: Implement the factory case**

In `src/providers/router.ts` — extend the signature type and add the case (existing literal-object callers stay valid because the new fields are optional):

```ts
import { AnySearchProvider } from "./search/anysearch";
import { BraveSearchProvider } from "./search/brave";
import { SearchRouter } from "./search/router";

export function buildSearch(s: {
  provider: string; apiKey: string;
  braveSearchKey?: string; braveAnswerKey?: string; anysearchKey?: string;
}): SearchProvider | undefined {
  switch (s.provider) {
    case "none":
      return undefined;
    case "mock":
      return new MockSearch();
    case "tavily":
      return new TavilyProvider(s.apiKey);
    case "router": {
      if (!s.braveSearchKey) throw new Error("SEARCH_PROVIDER=router 需要 BRAVE_SEARCH_API_KEY");
      const brave = new BraveSearchProvider(s.braveSearchKey, s.braveAnswerKey ?? "");
      const anysearch = s.anysearchKey ? new AnySearchProvider(s.anysearchKey) : undefined;
      return new SearchRouter({ brave, anysearch });
    }
    default:
      throw new Error(`未知搜索 provider: ${s.provider}`);
  }
}
```

- [ ] **Step 4: Full suite + typecheck green**

Run: `node_modules/.bin/vitest run && node_modules/.bin/tsc --noEmit`
Expected: ALL PASS (131 pre-existing + ~25 new), tsc clean.

- [ ] **Step 5: Commit**

```bash
git add src/providers/router.ts tests/providers.test.ts
git commit -m "feat(search): wire SearchRouter into provider factory (SEARCH_PROVIDER=router)"
```

- [ ] **Step 6: Create the opt-in live smoke script**

```js
// scripts/smoke-search.mjs
// 实网冒烟（用真实 key，按需运行）：node --env-file=.env scripts/smoke-search.mjs
// 每条链一个查询；authoritative 断言 sec.gov 进 top3。
import { buildSearch } from "../src/providers/router.ts";

const search = buildSearch({
  provider: "router",
  apiKey: "",
  braveSearchKey: process.env.BRAVE_SEARCH_API_KEY ?? "",
  braveAnswerKey: process.env.BRAVE_ANSWER_API_KEY ?? "",
  anysearchKey: process.env.ANYSEARCH_API_KEY ?? "",
});

const cases = [
  { q: "NVIDIA 10-K annual report SEC", intent: undefined, expectTop3: "sec.gov" },
  { q: "宁德时代 最新 动态", intent: undefined },
  { q: "china data center market outlook", intent: undefined },
  { q: "CATL battery market research", intent: "context" },
];

let failed = 0;
for (const c of cases) {
  const out = await search.search(c.q, { intent: c.intent, maxResults: 6 });
  const top3 = out.slice(0, 3).map((r) => r.domain ?? "");
  const ok = out.length >= 1 && (!c.expectTop3 || top3.some((d) => d.endsWith(c.expectTop3)));
  if (!ok) failed++;
  console.log(`${ok ? "✅" : "❌"} [${c.intent ?? "auto"}] "${c.q}" → ${out.length} results; top: ${out[0]?.provider}/${out[0]?.domain} ${out[0]?.sourceType}`);
}
process.exit(failed ? 1 : 0);
```

Run: `npx tsx --env-file=.env scripts/smoke-search.mjs`
Expected: 4 lines, all ✅ (authoritative query surfaces sec.gov in top 3). If AnySearch rate-limits, chains still pass via Brave.

- [ ] **Step 7: Activate + restart backend + verify live**

```bash
grep -q '^SEARCH_PROVIDER=router' .env || printf 'SEARCH_PROVIDER=router\n' >> .env
kill $(lsof -ti:8990 | head -1)   # launchd 自动重拉
sleep 8
curl -sS http://127.0.0.1:8990/health -w " [%{http_code}]\n" --max-time 10
tail -5 /tmp/refundai-backend-launchd.log 2>/dev/null | grep -oE "search=[a-z-]+" | tail -1
```

Expected: health 200；启动日志行含 `search=router`。

Then verify end-to-end through the public portal (search now feeds DCF extraction):

```bash
BASE="https://osbornmodel.com"
curl -sS -c /tmp/sm.txt -o /dev/null -X POST "$BASE/api/auth/login" -H "Content-Type: application/json" -d '{"password":"1234&Jason"}' --max-time 20
curl -sS -b /tmp/sm.txt -X POST "$BASE/api/dcf" -H "Content-Type: application/json" -d '{"company":"贵州茅台"}' --max-time 90 -o /tmp/sm_dcf.json -w "dcf [%{http_code}] %{time_total}s\n"
head -c 200 /tmp/sm_dcf.json
```

Expected: `dcf [200]`，返回真实解构 JSON（说明 router 在生产路径工作或至少不阻断——空结果时 skill 照常降级）。

- [ ] **Step 8: Final commit**

```bash
git add scripts/smoke-search.mjs
git commit -m "feat(search): live smoke script; router activated via SEARCH_PROVIDER=router"
```

---

## Self-review (done at plan time)

- **Spec coverage:** §3 interface → Task 1; keys/config → Task 2; §2 brave.ts → Tasks 5–6, anysearch.ts → Task 7, authoritative.ts → Task 3, lightrag.ts stub → Task 8, router.ts → Task 9 (+intent.ts Task 4, noted deviation); §4 routing table/failure semantics → Task 9; factory `case "router"` → Task 10; §5 deploy/rollback → Task 10 steps 7; §6 unit/contract/live-smoke → 各 task + Task 10 step 6; 现有 131 测试保持绿 → Tasks 1/2/10 全量跑。
- **Placeholders:** none — every step has complete code/commands with expected output.
- **Type consistency:** `SearchOpts`/`SearchIntent` defined in Task 1, consumed in Tasks 4/5/7/9; `hostnameOf` defined Task 3, imported Tasks 5/7; `searchWeb/searchNews/searchContext` defined Tasks 5–6, consumed Task 9 (fakes reference the same names); `buildSearch` widened signature (Task 10) keeps Task 2 config assignable and old literal callers valid.
```
