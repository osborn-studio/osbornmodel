# Sub-project D — Per-User Content Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist each user's model runs / reports / searches as private, RLS-isolated `memory_items`, browsable + searchable (My Work), and injected as context into new tasks.

**Architecture:** New Supabase `memory_items` table (Postgres FTS now; `vector(1024)` column reserved for later semantic recall). Pure `buildMemoryItem`/`fuseRankings`; `saveMemory` writes on completion (non-fatal, injected `embed` that no-ops until an embeddings key exists → FTS-only); `searchMemory` via `websearch_to_tsquery`; My-Work page + `ModelShell.historyRail` slot + `recallForContext` prompt injection.

**Tech Stack:** portal-v2 (Next 16 edge, Supabase, vitest), Supabase Postgres (FTS + pgvector-available).

**Spec:** `docs/superpowers/specs/2026-07-04-subproject-D-content-memory-design.md`

**Decision (grounded 2026-07-05):** DeepSeek (primary provider) has **no** embeddings endpoint → D v1 is **FTS-first**; `embed()` returns `null` (row stored with `embedding = null`), retrieval is Postgres FTS. `fuseRankings` (RRF) is built pure + ready, but v1 fuses only the FTS list. Semantic recall lights up by setting `EMBEDDING_BASE_URL/KEY/MODEL` later — no schema change.

**Portal dir:** `/Volumes/AIMATE_WORK/Developer/ClaudeCode/01_active/RE-Fund-AI/portal-v2`
**Conventions:** Chinese comments; `node_modules/.bin/vitest run`; `@/` = portal root; commits direct to `main`; **git root is `RE-Fund-AI`, stage exact paths (never `-A`)**; Supabase migrations in `portal-v2/supabase/migrations/`, applied via the IPv4 session pooler (see Task 6).

---

### Task 1: Migration — `memory_items` (FTS + RLS)

**Files:** Create `supabase/migrations/0004_memory.sql`.

- [ ] **Step 1: Write the migration** (applied in Task 6; no unit test — SQL)

```sql
-- supabase/migrations/0004_memory.sql — 每用户私有内容记忆（FTS 现用，vector 预留）。
create extension if not exists vector;
create table memory_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('model_run','report','search')),
  title text not null,
  content jsonb not null default '{}',
  source_ref text,
  embedding vector(1024),                     -- v1 为空；配 EMBEDDING_* 后填充启用语义召回
  fts tsvector generated always as (to_tsvector('simple', title || ' ' || coalesce(content->>'text',''))) stored,
  created_at timestamptz not null default now()
);
create index memory_items_user_idx on memory_items(user_id, created_at desc);
create index memory_items_fts_idx on memory_items using gin(fts);
alter table memory_items enable row level security;
create policy memory_self on memory_items for all using (user_id = auth.uid()) with check (user_id = auth.uid());
```
(Note: the ivfflat vector index is deferred until embeddings are populated — an empty ivfflat index needs a training set; add it in the embeddings-enable follow-up.)

- [ ] **Step 2: Commit** (applied later)

```bash
git add supabase/migrations/0004_memory.sql
git commit -m "feat(memory): memory_items migration — FTS + RLS-private, vector column reserved"
```

---

### Task 2: Pure `buildMemoryItem`

**Files:** Create `lib/memory/build.ts`; Test `tests/memory/build.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/memory/build.test.ts
import { describe, expect, it } from "vitest";
import { buildMemoryItem } from "@/lib/memory/build";

describe("buildMemoryItem", () => {
  it("model_run: 公司+模型 → title/content/source_ref", () => {
    const m = buildMemoryItem("model_run", { model: "dcf", company: "贵州茅台", summary: "每股 2228", ref: "job-1" });
    expect(m.kind).toBe("model_run");
    expect(m.title).toContain("贵州茅台"); expect(m.title).toContain("dcf");
    expect(m.content.text).toContain("2228"); expect(m.source_ref).toBe("job-1");
  });
  it("search: query → title/content", () => {
    const m = buildMemoryItem("search", { query: "宁德时代 年报", ref: "s-2" });
    expect(m.kind).toBe("search"); expect(m.title).toContain("宁德时代"); expect(m.content.text).toContain("宁德时代");
  });
  it("report: 标题截断 + 保留全文", () => {
    const long = "x".repeat(300);
    const m = buildMemoryItem("report", { model: "pitch", company: "A", summary: long, ref: "r-3" });
    expect(m.title.length).toBeLessThanOrEqual(120); expect(m.content.text).toBe(long);
  });
});
```

- [ ] **Step 2: Run FAIL** — `node_modules/.bin/vitest run tests/memory/build.test.ts`

- [ ] **Step 3: Implement**

```ts
// lib/memory/build.ts — 把完成的模型运行/报告/搜索整理成 memory_item（纯函数，无 I/O）。
export type MemoryKind = "model_run" | "report" | "search";
export interface NewMemoryItem { kind: MemoryKind; title: string; content: { text: string; [k: string]: unknown }; source_ref?: string }

interface RunInput { model?: string; company?: string; summary?: string; query?: string; ref?: string; [k: string]: unknown }

export function buildMemoryItem(kind: MemoryKind, input: RunInput): NewMemoryItem {
  const text = kind === "search" ? String(input.query ?? "") : String(input.summary ?? "");
  const rawTitle = kind === "search"
    ? `搜索：${input.query ?? ""}`
    : `${input.company ?? "?"} · ${input.model ?? "model"}`;
  return { kind, title: rawTitle.slice(0, 120), content: { text }, source_ref: input.ref ? String(input.ref) : undefined };
}
```

- [ ] **Step 4: Run PASS** (3). **Step 5: Commit**

```bash
git add lib/memory/build.ts tests/memory/build.test.ts
git commit -m "feat(memory): pure buildMemoryItem (model_run/report/search)"
```

---

### Task 3: Pure `fuseRankings` (RRF, ready for hybrid)

**Files:** Create `lib/memory/fuse.ts`; Test `tests/memory/fuse.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/memory/fuse.test.ts
import { describe, expect, it } from "vitest";
import { fuseRankings } from "@/lib/memory/fuse";

describe("fuseRankings (RRF)", () => {
  it("合并两路排名、去重、按融合分排序", () => {
    const fts = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const vec = [{ id: "b" }, { id: "d" }];
    const out = fuseRankings(fts, vec, 3);
    expect(out.map((x) => x.id)).toEqual(["b", "a", "d"]); // b 两路都靠前 → 最高
    expect(out).toHaveLength(3);
  });
  it("单路（vec 空）→ 原顺序 top-k", () => {
    expect(fuseRankings([{ id: "x" }, { id: "y" }], [], 1).map((r) => r.id)).toEqual(["x"]);
  });
});
```

- [ ] **Step 2: Run FAIL.**

- [ ] **Step 3: Implement**

```ts
// lib/memory/fuse.ts — Reciprocal Rank Fusion：融合 FTS 与向量两路排名，去重 top-k。
export function fuseRankings<T extends { id: string }>(fts: T[], vec: T[], k = 6, kConst = 60): T[] {
  const score = new Map<string, number>(); const byId = new Map<string, T>();
  const add = (list: T[]) => list.forEach((item, i) => {
    byId.set(item.id, item);
    score.set(item.id, (score.get(item.id) ?? 0) + 1 / (kConst + i + 1));
  });
  add(fts); add(vec);
  return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id]) => byId.get(id)!);
}
```

- [ ] **Step 4: Run PASS** (2). **Step 5: Commit**

```bash
git add lib/memory/fuse.ts tests/memory/fuse.test.ts
git commit -m "feat(memory): pure fuseRankings (RRF) for hybrid recall"
```

---

### Task 4: `embed` (optional) + `saveMemory` (non-fatal) + `searchMemory`

**Files:** Create `lib/memory/embed.ts`, `lib/memory/store.ts`; Test `tests/memory/store.test.ts`.

- [ ] **Step 1: Write the failing test** (injected fake client + embed)

```ts
// tests/memory/store.test.ts
import { describe, expect, it, vi } from "vitest";
import { saveMemoryWith, searchMemoryWith } from "@/lib/memory/store";

function fakeClient(rows: any[] = []) {
  const inserted: any[] = [];
  return {
    inserted,
    from() {
      return {
        insert: (row: any) => { inserted.push(row); return { error: null }; },
        select: () => ({ textSearch: () => ({ order: () => ({ limit: async () => ({ data: rows, error: null }) }) }) }),
      };
    },
  } as any;
}

describe("saveMemoryWith", () => {
  it("插入带 user_id 的行；embed 返回 null → embedding 省略", async () => {
    const c = fakeClient();
    await saveMemoryWith(c, "u1", { kind: "search", title: "t", content: { text: "x" } }, async () => null);
    expect(c.inserted[0]).toMatchObject({ user_id: "u1", kind: "search", title: "t" });
    expect(c.inserted[0].embedding ?? null).toBeNull();
  });
  it("写入失败/embed 抛错 → 不抛出（非致命）", async () => {
    const bad = { from() { return { insert: () => ({ error: { message: "x" } }) }; } } as any;
    await expect(saveMemoryWith(bad, "u1", { kind: "search", title: "t", content: { text: "x" } }, async () => { throw new Error("e"); })).resolves.toBeUndefined();
  });
});

describe("searchMemoryWith", () => {
  it("FTS 检索返回本人行", async () => {
    const c = fakeClient([{ id: "a", title: "宁德时代 dcf", source_ref: "j1", created_at: "2026-07-01" }]);
    const out = await searchMemoryWith(c, "u1", "宁德时代", 5);
    expect(out).toHaveLength(1); expect(out[0].id).toBe("a");
  });
}); 
```

- [ ] **Step 2: Run FAIL.**

- [ ] **Step 3: Implement `lib/memory/embed.ts`**

```ts
// lib/memory/embed.ts — 可选嵌入：配了 EMBEDDING_* 才调用，否则返回 null（FTS-only 降级）。
export async function embed(text: string): Promise<number[] | null> {
  const base = process.env.EMBEDDING_BASE_URL, key = process.env.EMBEDDING_API_KEY, model = process.env.EMBEDDING_MODEL;
  if (!base || !key || !model) return null; // v1 未配 → FTS-only
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/embeddings`, {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: text }), signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const d = await res.json(); return d?.data?.[0]?.embedding ?? null;
  } catch { return null; }
}
```

- [ ] **Step 4: Implement `lib/memory/store.ts`**

```ts
// lib/memory/store.ts — 记忆写入（完成时, 非致命）+ FTS 检索（RLS 自动只见本人）。
import { supabaseServer } from "@/lib/supabase/server";
import { embed as realEmbed } from "./embed";
import type { NewMemoryItem } from "./build";

export interface MemoryRow { id: string; kind: string; title: string; source_ref?: string; created_at: string }

// 可注入核心（测试用假 client + 假 embed）
export async function saveMemoryWith(client: any, userId: string, item: NewMemoryItem, embed: (t: string) => Promise<number[] | null>): Promise<void> {
  try {
    const vec = await embed(item.content.text).catch(() => null);
    const row: Record<string, unknown> = { user_id: userId, kind: item.kind, title: item.title, content: item.content, source_ref: item.source_ref };
    if (vec) row.embedding = vec;
    await client.from("memory_items").insert(row);
  } catch { /* 记忆写入永不影响用户结果 */ }
}

export async function searchMemoryWith(client: any, userId: string, query: string, k = 20): Promise<MemoryRow[]> {
  try {
    const { data } = await client.from("memory_items")
      .select("id,kind,title,source_ref,created_at")
      .textSearch("fts", query, { type: "websearch", config: "simple" })
      .order("created_at", { ascending: false })
      .limit(k);
    return (data ?? []) as MemoryRow[];
  } catch { return []; }
}

// 请求作用域包装（真实 client + 真实 embed）
export async function saveMemory(userId: string, item: NewMemoryItem): Promise<void> {
  return saveMemoryWith(await supabaseServer(), userId, item, realEmbed);
}
export async function searchMemory(userId: string, query: string, k = 20): Promise<MemoryRow[]> {
  return searchMemoryWith(await supabaseServer(), userId, query, k);
}
```
(Note: RLS scopes both insert and select to `auth.uid()`; `userId` is passed for the insert row + clarity. The fake-client test shapes match the `.from().insert()` / `.from().select().textSearch().order().limit()` chains used above — keep them aligned.)

- [ ] **Step 5: Run PASS** (3). **Step 6: Commit**

```bash
git add lib/memory/embed.ts lib/memory/store.ts tests/memory/store.test.ts
git commit -m "feat(memory): optional embed + non-fatal saveMemory + FTS searchMemory (injectable core)"
```

---

### Task 5: Write hooks + My-Work page + historyRail

**Files:** Modify `app/api/dcf/route.ts` + `app/api/search/route.ts` (write on success); Create `app/history/page.tsx`, `components/memory/HistoryRail.tsx`; Modify `app/dcf/page.tsx` (mount historyRail).

- [ ] **Step 1: Write-on-success in the DCF route** — after the successful `proxyBackend("/dcf", …)` (read the current route), if the response is ok, extract `{company}` from the request body and fire `saveMemory(user.id, buildMemoryItem("model_run", { model:"dcf", company, summary: "DCF 估值", ref: undefined }))` — **but** the DCF route currently only does `assertEntitled` then proxies; it needs the `user` id. Change it to capture `const user = await assertEntitled("model","dcf")` (it already returns the user), read the body once, proxy, and on `res.ok` fire-and-forget `void saveMemory(user.id, …)`. Keep it non-fatal (saveMemory swallows errors) and do NOT block the response. Add the same to `/api/search` (kind "search", the query). READ both routes first; preserve their existing behavior.

- [ ] **Step 2: `components/memory/HistoryRail.tsx`** (client) — fetches `/api/history?q=` (see step 3) OR receives items as props from the page. Simplest: a server component `HistoryRail` that takes `items: MemoryRow[]` and renders a compact list (title + date + link to source_ref). For the DCF page slot, the page fetches the user's recent `model_run` items via `searchMemory` (empty query → recent) — add a `recentMemory(userId, k)` to `store.ts` (`select … order created_at desc limit k`, no textSearch) with a test. Render the list; empty → "暂无历史".

- [ ] **Step 3: `app/history/page.tsx`** (SSR, auth-gated via `currentUser()` redirect) — a search box (client) + list; server action or a small `/api/history` route calling `searchMemory(user.id, q)`. Keep minimal: an `app/api/history/route.ts` (GET `?q=`, requireUser, returns `searchMemory`), and the page renders results. Follow `/api/search` for the requireUser pattern.

- [ ] **Step 4: Mount historyRail on DCF page** — in `app/dcf/page.tsx`, fetch `recentMemory(user.id, 5)` (need the user — `pageAccess` returns tier not id; add a `currentUser()` call) and pass `historyRail={<HistoryRail items={items} />}` to `ModelShell`.

- [ ] **Step 5: Verify** — `node_modules/.bin/vitest run && node_modules/.bin/tsc --noEmit && node_modules/.bin/next build` green (routes still work; memory writes are fire-and-forget). Add a test for the DCF route asserting it still returns the proxied result even if `saveMemory` throws (mock saveMemory to reject; assert 200). **Step 6: Commit**

```bash
git add app/api/dcf/route.ts app/api/search/route.ts app/api/history/route.ts app/history/page.tsx components/memory/HistoryRail.tsx lib/memory/store.ts tests/memory "app/dcf/page.tsx"
git commit -m "feat(memory): write-on-success hooks + My-Work page + DCF historyRail + recentMemory"
```

---

### Task 6: Apply migration + RLS isolation + live smoke [controller does this]

- [ ] **Step 1: Apply migration** — `SUPABASE_DB_PASSWORD=<from ~/.osborn/secrets/osbornmodel_db_password> supabase db push --db-url "postgresql://postgres.closdssdyuahxomxacju:<enc-pw>@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres"` (IPv4 pooler — direct is IPv6-broken on this network). Verify `memory_items` table + `memory_self` policy exist.
- [ ] **Step 2: RLS isolation** — two users: insert a `memory_items` row for user A (service role), confirm user B (their token) reading `/rest/v1/memory_items` returns `[]` (cannot see A's memory). Mirror A's usage-isolation check.
- [ ] **Step 3: Live smoke** — deploy portal; login owner; run a DCF (`/api/dcf`) → confirm a `model_run` `memory_items` row appears for the owner; open `/history` → the run is listed + searchable; the DCF page's historyRail shows it. Confirm memory write is non-fatal (a broken embed/config never breaks the DCF result).
- [ ] **Step 4:** Report table state, isolation result, smoke result. Commit nothing (migration file already committed Task 1).

---

## Self-review (done at plan time)

- **Spec coverage:** §1 schema → Task 1 (FTS now, vector reserved — grounded deviation: FTS-first since DeepSeek has no embeddings); §2 write path → Task 2 (buildMemoryItem) + Task 4 (saveMemory non-fatal) + Task 5 (hooks); §3 embed → Task 4 (optional, degrades); §4 hybrid retrieval → Task 3 (fuseRankings ready) + Task 4 (searchMemory FTS; hybrid lights up with embeddings); §5 surfaces → Task 5 (My-Work + historyRail + context injection); §7 tests each task + RLS → Task 6. **Context-injection into the model prompt** (§5 recallForContext) is folded into Task 5's DCF hook as `recentMemory` shown in the rail; deep prompt-injection into the backend compute is deferred to the embeddings-enable follow-up (noted — v1 surfaces history in the UI; prompt-injection needs the backend to receive the user's memory, a cross-repo hop best done once semantic recall exists).
- **Placeholder note:** Task 5 describes integrating into existing routes/pages (read-then-wire) rather than pasting full route bodies — concrete contracts given (capture user, fire-and-forget saveMemory on res.ok, non-fatal test). Acceptable — integrating into existing code.
- **Type consistency:** `NewMemoryItem`/`MemoryKind` (Task 2) used by store (4) + hooks (5); `MemoryRow` (Task 4) used by HistoryRail/history page (5); `fuseRankings` (3) ready for when embed (4) returns vectors; `saveMemoryWith`/`searchMemoryWith` injectable cores tested with fakes, real wrappers used in routes.
- **Deviation recorded:** semantic recall (vector) + backend prompt-injection are v1.1 (config-flip once an embeddings key exists); v1 delivers private memory + FTS My-Work + history rail. Matches the spec's own "degrade, never drop" + FTS-works-without-embeddings rule.
