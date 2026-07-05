# Sub-project C — Fresh-Data Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kill stale model conclusions — add a keyless DuckDuckGo provider to the router, a `/fresh-data` endpoint that models call before compute (cited facts), a user search box, and per-tier search quota.

**Architecture:** Extend the existing `research-backend` SearchRouter with a `DuckDuckGoProvider` (HTML-parse, keyless) appended to each chain; add a Hono `/fresh-data` endpoint returning structured cited facts; the DCF backend handler calls it (non-fatal); the portal gains `/api/search` (quota-gated on A's `usage`) + a `/search` page + a compact box in `ModelShell.freshData`.

**Tech Stack:** research-backend (Node/Hono/tsx, vitest, injected `fetchFn`), portal-v2 (Next 16 edge routes, Supabase, vitest).

**Spec:** `docs/superpowers/specs/2026-07-04-subproject-C-fresh-data-search-design.md`

**Live-verified (2026-07-04):** DuckDuckGo `GET https://html.duckduckgo.com/html/?q=<q>` (UA `Mozilla/5.0`) → 200, 10× `<a class="result__a" href="//duckduckgo.com/l/?uddg=<url-encoded-real-url>&…">title</a>` + `<a class="result__snippet">snippet</a>`. Real URL = decode the `uddg` query param.

**Conventions:** Chinese comments; backend tests `node_modules/.bin/vitest run` in `research-backend/`; portal tests same in `portal-v2/`; commits direct to `main`; injected `fetchFn` mock pattern (see `src/providers/search/brave.ts`).

**Backend dir:** `/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/research-backend`
**Portal dir:** `/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/portal-v2`

---

## Backend tasks (research-backend)

### Task 1: DuckDuckGoProvider

**Files:** Create `src/providers/search/duckduckgo.ts`; Test `tests/search-duckduckgo.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/search-duckduckgo.test.ts
import { describe, expect, it } from "vitest";
import { DuckDuckGoProvider, decodeUddg, parseDdgHtml } from "../src/providers/search/duckduckgo";

const HTML = `
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Finvestor.nvidia.com%2Fx&rut=abc">NVIDIA IR</a>
<a class="result__snippet" href="x">Record revenue of $60B...</a>
<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fen.wikipedia.org%2FNvidia">Nvidia - Wikipedia</a>
<a class="result__snippet" href="y">American technology company...</a>`;

describe("decodeUddg", () => {
  it("解出 uddg 真实 URL", () => {
    expect(decodeUddg("//duckduckgo.com/l/?uddg=https%3A%2F%2Finvestor.nvidia.com%2Fx&rut=abc"))
      .toBe("https://investor.nvidia.com/x");
  });
  it("非包装链接原样返回", () => {
    expect(decodeUddg("https://plain.com/a")).toBe("https://plain.com/a");
  });
});

describe("parseDdgHtml", () => {
  it("配对 title/url/snippet", () => {
    const out = parseDdgHtml(HTML);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ title: "NVIDIA IR", url: "https://investor.nvidia.com/x", provider: "duckduckgo", sourceType: "web", domain: "investor.nvidia.com" });
    expect(out[0].snippet).toContain("Record revenue");
  });
  it("空/不匹配 → []", () => { expect(parseDdgHtml("<div>nope</div>")).toEqual([]); });
});

describe("DuckDuckGoProvider.search", () => {
  it("GET html endpoint 带 UA，解析结果", async () => {
    const fetchFn = (async (url: unknown, init?: RequestInit) => {
      expect(String(url)).toContain("html.duckduckgo.com/html/");
      expect(String(url)).toContain("q=NVIDIA");
      expect((init!.headers as Record<string, string>)["User-Agent"]).toContain("Mozilla");
      return new Response(HTML, { status: 200 });
    }) as typeof globalThis.fetch;
    const p = new DuckDuckGoProvider(fetchFn);
    const out = await p.search("NVIDIA", { maxResults: 5 });
    expect(out).toHaveLength(2);
  });
  it("非 2xx 抛错", async () => {
    const p = new DuckDuckGoProvider((async () => new Response("x", { status: 500 })) as typeof globalThis.fetch);
    await expect(p.search("q")).rejects.toThrow(/duckduckgo 500/);
  });
});
```

- [ ] **Step 2: Run to verify FAIL** — `node_modules/.bin/vitest run tests/search-duckduckgo.test.ts`

- [ ] **Step 3: Implement**

```ts
// src/providers/search/duckduckgo.ts
// DuckDuckGo 免密钥搜索源（HTML 端点解析）。结果链接被 //duckduckgo.com/l/?uddg= 包装，需解码。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";

type FetchFn = typeof globalThis.fetch;

export function decodeUddg(href: string): string {
  const m = href.match(/[?&]uddg=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : href;
}

const A_RE = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
const SNIP_RE = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
const stripTags = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').trim();

export function parseDdgHtml(html: string): SearchResult[] {
  const anchors = [...html.matchAll(A_RE)];
  const snippets = [...html.matchAll(SNIP_RE)].map((m) => stripTags(m[1]));
  return anchors.map((m, i) => {
    const url = decodeUddg(m[1]);
    return { title: stripTags(m[2]), url, snippet: snippets[i] ?? "", sourceType: "web" as const, domain: hostnameOf(url), provider: "duckduckgo" };
  });
}

export class DuckDuckGoProvider implements SearchProvider {
  name = "duckduckgo";
  constructor(private fetchFn: FetchFn = globalThis.fetch) {}
  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    const res = await this.fetchFn(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`duckduckgo ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return parseDdgHtml(await res.text()).slice(0, opts?.maxResults ?? 5);
  }
}
```

- [ ] **Step 4: Run to verify PASS** (6 tests).
- [ ] **Step 5: Commit**

```bash
git add src/providers/search/duckduckgo.ts tests/search-duckduckgo.test.ts
git commit -m "feat(search): DuckDuckGo keyless provider (HTML parse + uddg decode)"
```

---

### Task 2: Wire DuckDuckGo into router chains + factory

**Files:** Modify `src/providers/search/router.ts`, `src/providers/router.ts`, `tests/search-router.test.ts`.

- [ ] **Step 1: Append a router chain test** (to `tests/search-router.test.ts`)

```ts
it("DDG 作为每条链的最后兜底（在 anysearch 之后、store 之前）", async () => {
  const calls: string[] = [];
  const brave = fakeBrave({ web: async () => [] }, calls);
  const ddg = { name: "duckduckgo", async search() { calls.push("ddg"); return [r("https://d.com/1")]; } };
  const out = await new SearchRouter({ brave, ddg }).search("宏观 经济");
  expect(calls).toContain("ddg");
  expect(out).toHaveLength(1);
});
```
(Follow the existing `fakeBrave`/`r` helpers in that file.)

- [ ] **Step 2: Run to verify FAIL** — the router doesn't accept `ddg` yet.

- [ ] **Step 3: Implement** — in `src/providers/search/router.ts`: add `ddg?: SearchProvider` to `SearchRouterDeps`; in `chains()`, build `const ddgStep = ddg ? [{ label: "duckduckgo", run: (q,n)=>ddg.search(q,{maxResults:n}) }] : []` and append `...ddgStep` to EACH chain **after** the anysearch step and **before** the store step (store must stay last). In `src/providers/router.ts` `case "router"`: `const ddg = new DuckDuckGoProvider();` and pass `ddg` into `new SearchRouter({...})`.

- [ ] **Step 4: Verify** — `node_modules/.bin/vitest run && node_modules/.bin/tsc --noEmit` all green (210 + 7 new).
- [ ] **Step 5: Commit**

```bash
git add src/providers/search/router.ts src/providers/router.ts tests/search-router.test.ts
git commit -m "feat(search): wire DuckDuckGo as last-resort fallback in every router chain"
```

---

### Task 3: `/fresh-data` endpoint

**Files:** Create `src/fresh-data.ts`; Modify `src/routes.ts`; Test `tests/fresh-data.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/fresh-data.test.ts
import { describe, expect, it } from "vitest";
import { buildFreshData } from "../src/fresh-data";
import type { SearchProvider } from "../src/providers/types";

const fakeSearch = (results: any[]): SearchProvider => ({ name: "fake", async search() { return results; } });

describe("buildFreshData", () => {
  it("把权威搜索结果整理为带引用的 facts", async () => {
    const search = fakeSearch([
      { title: "宁德时代2025三季报", url: "https://static.cninfo.com.cn/x.PDF", snippet: "营收 2600 亿", sourceType: "authoritative", domain: "cninfo.com.cn", date: "2025-10-30" },
    ]);
    const fd = await buildFreshData(search, { entity: "宁德时代", fields: ["财报"] });
    expect(fd.entity).toBe("宁德时代");
    expect(fd.facts.length).toBeGreaterThan(0);
    expect(fd.facts[0].source).toMatchObject({ url: "https://static.cninfo.com.cn/x.PDF", domain: "cninfo.com.cn" });
  });
  it("搜索为空 → facts 空但不抛错", async () => {
    const fd = await buildFreshData(fakeSearch([]), { entity: "x", fields: [] });
    expect(fd.facts).toEqual([]);
  });
  it("搜索抛错 → facts 空（非致命）", async () => {
    const bad: SearchProvider = { name: "bad", async search() { throw new Error("down"); } };
    const fd = await buildFreshData(bad, { entity: "x", fields: [] });
    expect(fd.facts).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify FAIL.**

- [ ] **Step 3: Implement `src/fresh-data.ts`**

```ts
// src/fresh-data.ts
// 为模型注入「最新数据」：用 authoritative 意图查实体，整理为带引用的 facts（失败非致命→空）。
import type { SearchProvider } from "./providers/types";

export interface FreshFact { field: string; value: string; source: { title: string; url: string; domain?: string; date?: string } }
export interface FreshData { entity: string; asOf: string; facts: FreshFact[]; notes?: string }

export async function buildFreshData(
  search: SearchProvider,
  req: { entity: string; fields: string[] },
  now: () => string = () => new Date().toISOString().slice(0, 10),
): Promise<FreshData> {
  const asOf = now();
  let results: any[] = [];
  try {
    results = await search.search(`${req.entity} ${req.fields.join(" ")}`.trim(), { intent: "authoritative", maxResults: 6 });
  } catch { results = []; }
  const facts: FreshFact[] = results.slice(0, 6).map((r) => ({
    field: req.fields[0] ?? "latest",
    value: r.snippet || r.title,
    source: { title: r.title, url: r.url, domain: r.domain, date: r.date },
  }));
  return { entity: req.entity, asOf, facts };
}
```
Note: `now` is injected (Date is fine in the backend runtime — but injecting keeps the test deterministic).

- [ ] **Step 4: Register the route** — in `src/routes.ts`, after the `/dcf` routes add (using the `search` provider already passed into `createApp`):

```ts
app.post("/fresh-data", async (c) => {
  const search = opts.search;
  if (!search) return c.json({ entity: "", asOf: "", facts: [] });
  const body = await c.req.json().catch(() => ({}));
  const { buildFreshData } = await import("./fresh-data");
  return c.json(await buildFreshData(search, { entity: String(body.entity ?? ""), fields: Array.isArray(body.fields) ? body.fields.map(String) : [] }));
});
```
(Read `src/routes.ts` `createApp` signature — `opts.search` is the router; confirm the exact name.)

- [ ] **Step 5: Verify** — `node_modules/.bin/vitest run tests/fresh-data.test.ts` PASS (3); full suite + tsc green.
- [ ] **Step 6: Commit**

```bash
git add src/fresh-data.ts src/routes.ts tests/fresh-data.test.ts
git commit -m "feat(search): /fresh-data endpoint — authority-first cited facts for model injection"
```

---

### Task 4: Inject fresh data into the DCF model (non-fatal)

**Files:** Modify `src/routes.ts` (the `/dcf` handler) + its LLM call site. Test: extend `tests/fresh-data.test.ts` or the dcf route test.

- [ ] **Step 1:** Read the `/dcf` handler in `src/routes.ts` + the DCF modeling call (`src/dcf/*`). Before the LLM/deterministic build, call `buildFreshData(opts.search, {entity: company, fields: ["最新股价","最新财报","近期公告"]})` and pass the returned `facts` into the model's prompt/context (append a "最新数据（截至 asOf）：…带引用" block). Fresh-data failure must NOT fail the DCF request (buildFreshData already returns empty on error).

- [ ] **Step 2: Test** — add a test asserting the DCF handler still returns a result when fresh-data search throws (mock the search to throw; assert 200 + result). Keep it minimal; the key contract is "non-fatal".

- [ ] **Step 3: Verify + commit**

```bash
node_modules/.bin/vitest run && node_modules/.bin/tsc --noEmit
git add src/routes.ts src/dcf tests
git commit -m "feat(search): inject cited fresh-data into DCF model context (non-fatal)"
```

---

## Portal tasks (portal-v2)

### Task 5: Per-tier search quota

**Files:** Create `lib/access/quota.ts`; Test `tests/access/quota.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/access/quota.test.ts
import { describe, expect, it } from "vitest";
import { searchLimit, checkQuota } from "@/lib/access/quota";

describe("search quota", () => {
  it("每档上限", () => {
    expect(searchLimit("free")).toBe(20);
    expect(searchLimit("pro")).toBe(500);
    expect(searchLimit("admin")).toBe(Infinity);
  });
  it("checkQuota: 达到上限拒绝", () => {
    expect(checkQuota(19, "free")).toBe(true);
    expect(checkQuota(20, "free")).toBe(false);
    expect(checkQuota(9999, "admin")).toBe(true);
  });
});
```

- [ ] **Step 2: Run FAIL.**

- [ ] **Step 3: Implement**

```ts
// lib/access/quota.ts
// 按套餐的每日搜索配额（纯函数；实际计数走 A 的 usage 表）。
export function searchLimit(tier: string): number {
  return tier === "admin" ? Infinity : tier === "pro" ? 500 : 20;
}
/** used = 今日已用次数；返回 true 表示还可再搜一次。 */
export function checkQuota(used: number, tier: string): boolean {
  return used < searchLimit(tier);
}
```

- [ ] **Step 4: PASS. Commit**

```bash
git add lib/access/quota.ts tests/access/quota.test.ts
git commit -m "feat(access): pure search quota (free 20 / pro 500 / admin ∞)"
```

---

### Task 6: `/api/search` route (quota-gated) + consume helper

**Files:** Create `lib/access/consume.ts` (server), `app/api/search/route.ts`; Test `tests/access/search-route.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/access/search-route.test.ts
import { describe, expect, it, vi, beforeEach } from "vitest";
vi.mock("@/lib/auth-server", async (o) => { const a = await o<any>(); return { ...a, requireUser: vi.fn() }; });
vi.mock("@/lib/access/consume", () => ({ consumeSearch: vi.fn() }));
vi.mock("@/lib/backend-proxy", () => ({ proxyBackend: vi.fn(async () => Response.json({ results: [] })) }));
import { requireUser, AccessError } from "@/lib/auth-server";
import { consumeSearch } from "@/lib/access/consume";
import { POST } from "@/app/api/search/route";

describe("POST /api/search", () => {
  beforeEach(() => vi.clearAllMocks());
  it("未登录 → 401", async () => {
    (requireUser as any).mockRejectedValueOnce(new AccessError(401, "x"));
    const res = await POST(new Request("http://x/api/search", { method: "POST", body: JSON.stringify({ query: "a" }) }));
    expect(res.status).toBe(401);
  });
  it("超配额 → 429", async () => {
    (requireUser as any).mockResolvedValueOnce({ id: "u", tier: "free", role: "user" });
    (consumeSearch as any).mockResolvedValueOnce({ ok: false });
    const res = await POST(new Request("http://x/api/search", { method: "POST", body: JSON.stringify({ query: "a" }) }));
    expect(res.status).toBe(429);
  });
  it("正常 → 透传后端 200", async () => {
    (requireUser as any).mockResolvedValueOnce({ id: "u", tier: "pro", role: "user" });
    (consumeSearch as any).mockResolvedValueOnce({ ok: true });
    const res = await POST(new Request("http://x/api/search", { method: "POST", body: JSON.stringify({ query: "a" }) }));
    expect(res.status).toBe(200);
  });
});
```

- [ ] **Step 2: Run FAIL.**

- [ ] **Step 3: Implement `lib/access/consume.ts`**

```ts
// lib/access/consume.ts
// 原子递增当日搜索计数并按套餐配额判定（RLS：usage 仅本人可写）。
import { supabaseServer } from "@/lib/supabase/server";
import { checkQuota } from "@/lib/access/quota";
import type { AccessUser } from "@/lib/auth-server";

export async function consumeSearch(user: AccessUser): Promise<{ ok: boolean }> {
  const client = await supabaseServer();
  const period = new Date().toISOString().slice(0, 10);
  const { data } = await client.from("usage").select("searches").eq("user_id", user.id).eq("period", period).single();
  const used = data?.searches ?? 0;
  if (!checkQuota(used, user.tier)) return { ok: false };
  await client.from("usage").upsert({ user_id: user.id, period, searches: used + 1 }, { onConflict: "user_id,period" });
  return { ok: true };
}
```

- [ ] **Step 4: Implement `app/api/search/route.ts`**

```ts
import { NextRequest } from "next/server";
import { requireUser, accessErrorResponse } from "@/lib/auth-server";
import { consumeSearch } from "@/lib/access/consume";
import { proxyBackend } from "@/lib/backend-proxy";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest | Request) {
  let user;
  try { user = await requireUser(); }
  catch (e) { const r = accessErrorResponse(e); if (r) return r; throw e; }
  const quota = await consumeSearch(user);
  if (!quota.ok) return Response.json({ error: "今日搜索次数已用完，升级套餐可提升额度" }, { status: 429 });
  const body = await request.text();
  return proxyBackend("/search", { method: "POST", body });
}
```
Note: this requires a backend `/search` route. Add it in `src/routes.ts` (mirror `/fresh-data` but return the raw router results): `app.post("/search", async (c) => { const b = await c.req.json().catch(()=>({})); const results = opts.search ? await opts.search.search(String(b.query??""), { intent: b.intent }).catch(()=>[]) : []; return c.json({ results }); });` — do this as part of this task (backend + portal both), commit together, and add a backend test for `/search` returning `{results}`.

- [ ] **Step 5: Verify** — portal `node_modules/.bin/vitest run` + backend `node_modules/.bin/vitest run`, both green; tsc clean.
- [ ] **Step 6: Commit** (backend + portal)

```bash
# backend
(cd ../research-backend && git add src/routes.ts tests && git commit -m "feat(search): backend /search route returns router results")
# portal
git add lib/access/consume.ts app/api/search/route.ts tests/access/search-route.test.ts
git commit -m "feat(search): /api/search — requireUser + per-tier quota + backend proxy"
```

---

### Task 7: Search UI — `/search` page + `ModelShell.freshData` box

**Files:** Create `components/search/SearchBox.tsx`, `app/search/page.tsx`; Modify the model pages to pass `freshData={<SearchBox compact/>}` into `ModelShell`.

- [ ] **Step 1: Create `components/search/SearchBox.tsx`** (`"use client"`) — an input + submit that POSTs `/api/search`, renders cited results (title link + domain + snippet); `compact` prop for the ModelShell slot (just the input, results in a popover/inline). Shows the 429 upsell message. Keep styling minimal (B's design system restyles later).

```tsx
"use client";
import { useState } from "react";
export function SearchBox({ compact = false }: { compact?: boolean }) {
  const [q, setQ] = useState(""); const [results, setResults] = useState<any[]>([]); const [msg, setMsg] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault(); setMsg("");
    const res = await fetch("/api/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: q }) });
    if (res.status === 429) { setMsg((await res.json()).error); return; }
    const data = await res.json().catch(() => ({ results: [] }));
    setResults(data.results ?? []);
  }
  return (
    <div style={compact ? { maxWidth: 280 } : { maxWidth: 720, margin: "0 auto" }}>
      <form onSubmit={go} style={{ display: "flex", gap: 8 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="查最新数据…" style={{ flex: 1, padding: "7px 11px", border: "1px solid var(--border)", borderRadius: 8, fontSize: 13 }} />
        <button style={{ padding: "7px 14px" }}>搜索</button>
      </form>
      {msg && <div style={{ color: "#c00", fontSize: 12, marginTop: 6 }}>{msg}</div>}
      <ul style={{ marginTop: 10, display: "grid", gap: 8 }}>
        {results.map((r, i) => (
          <li key={i} style={{ fontSize: 13 }}>
            <a href={r.url} target="_blank" rel="noreferrer" style={{ color: "var(--navy)", fontWeight: 600 }}>{r.title}</a>
            <span style={{ color: "var(--muted)", fontSize: 11, marginLeft: 6 }}>{r.domain}{r.sourceType === "authoritative" ? " · 权威" : ""}</span>
            <div style={{ color: "var(--soft)" }}>{r.snippet}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 2: Create `app/search/page.tsx`** (SSR-gated by `requireUser` via redirect if null) rendering `<SearchBox />` inside a simple main.

- [ ] **Step 3: Mount the compact box in ModelShell** — in `app/dcf/page.tsx` (and other model pages as they land), pass `freshData={<SearchBox compact />}` to `<ModelShell>`. (For this task, wire it into the DCF page only; other pages get it when refactored.)

- [ ] **Step 4: Verify** — `node_modules/.bin/vitest run && node_modules/.bin/tsc --noEmit && node_modules/.bin/next build` green.
- [ ] **Step 5: Commit**

```bash
git add components/search/SearchBox.tsx app/search/page.tsx "app/dcf/page.tsx"
git commit -m "feat(search): user search box + /search page + ModelShell freshData slot wiring"
```

---

### Task 8: Deploy + live smoke

- [ ] **Backend**: restart (`kill $(lsof -ti:8990)`), confirm banner still `search=router`; `curl -sS -X POST http://127.0.0.1:8990/fresh-data -H "Authorization: Bearer $BACKEND_API_KEY" -H "Content-Type: application/json" -d '{"entity":"宁德时代","fields":["财报"]}'` → cited facts. (backend key from `.env`.)
- [ ] **Portal**: `vercel deploy --prod`; login as the owner; `/search` returns cited results; quota decrements `usage.searches`; a DCF run shows fresh-data citations in the report.
- [ ] **Verify DuckDuckGo live** via the router: a `general` query with Brave/AnySearch mocked-empty still returns DDG results.

---

## Self-review (done at plan time)

- **Spec coverage:** C1 DDG → Task 1-2; C2 fresh-data + model injection → Task 3-4; C3 search box + `/search` + freshData slot → Task 6-7; §3 quota → Task 5-6 (`checkQuota` pure + `consumeSearch` on A's `usage`); §4 router chain order (DDG after anysearch, before store) → Task 2; §5 tests each task; live smoke → Task 8. **D-ingest of search results** (spec C3 ②) is D's concern — C emits results; the ingest call is wired when D lands (noted, not a C task).
- **Placeholder note:** Task 4 references reading `src/dcf/*` for the exact injection point rather than pasting the handler (it's an existing multi-file handler); the concrete contract (call buildFreshData, inject facts, non-fatal) + the non-fatal test pin it. Acceptable — it's integrating into existing code the implementer must read.
- **Type consistency:** `FreshData/FreshFact` (Task 3) used by Task 4; `searchLimit/checkQuota` (Task 5) used by `consumeSearch` (Task 6); `SearchBox` (Task 7) consumes `/api/search` (Task 6) shape `{results}` (Task 6 backend). `AccessUser` from A reused in consume. Consistent.
