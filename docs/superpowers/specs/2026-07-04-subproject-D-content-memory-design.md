# Sub-project D Design — Per-User Content Memory (本站内容记忆)

- **Status:** Design (2026-07-04). Part of the [umbrella](2026-07-04-osbornmodel-platform-umbrella-design.md). Depends on **A** (identity + Supabase + RLS) + **B** (`ModelShell.historyRail` slot + `lib/models/<x>/transform` outputs). Parallel with **C**.
- **Goal:** each user's own outputs (model runs, reports, searches) are **remembered, browsable, searchable, and injected as context** into new tasks — private, RLS-isolated.

## 1. Data model (new migration, extends A's schema)

```sql
-- supabase/migrations/0004_memory.sql
create extension if not exists vector;
create table memory_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('model_run','report','search')),
  title text not null,
  content jsonb not null,          -- structured summary of the run/report/search
  source_ref text,                 -- e.g. job id / model id
  embedding vector(1024),          -- N = chosen embedding model dim (see §3); pinned here
  fts tsvector generated always as (to_tsvector('simple', title || ' ' || coalesce(content->>'text',''))) stored,
  created_at timestamptz not null default now()
);
create index memory_items_user_idx on memory_items(user_id, created_at desc);
create index memory_items_fts_idx on memory_items using gin(fts);
create index memory_items_vec_idx on memory_items using ivfflat (embedding vector_cosine_ops);
alter table memory_items enable row level security;
create policy memory_self on memory_items for all using (user_id = auth.uid()) with check (user_id = auth.uid());
```
Private by construction (RLS self-only) — mirrors the umbrella's "per-user private" decision. `simple` config for CJK-tolerant FTS (no stemming; pairs with vector for recall).

## 2. Write path (persist on completion)

Pure `buildMemoryItem(kind, run): NewMemoryItem` (portal `lib/memory/build.ts`) turns a finished model run / report / search into `{kind, title, content, source_ref}` — **no I/O, unit-tested**. The portal API routes (after a successful `/api/dcf`, `/api/models/[id]/compute`, report fetch, and C's `/api/search`) call `saveMemory(user, item, deps:{embed})`:
- `embed(text)` (injected) → embedding vector (real impl calls the openai-compat embeddings endpoint; §3).
- insert into `memory_items` via the user's Supabase client (RLS enforces `user_id`).
Fire-and-forget with a try/catch — **memory write never blocks or fails the user's actual result** (mirrors C's fresh-data non-fatal rule).

## 3. Embedding provider

Reuse the backend's openai-compat provider (a small embeddings model, e.g. `text-embedding-v3` / equivalent, **dim 1024** — pinned in the migration). `lib/memory/embed.ts` posts `{input}` to the embeddings endpoint (env `EMBEDDING_*`, falls back to `PRIMARY_*`); returns `number[]`. Injectable so tests pass a fake `embed`. No embedding → row still stored with `embedding = null` (FTS-only retrieval still works — degrade, never drop).

## 4. Retrieval (hybrid)

`searchMemory(user, query, k)` — **hybrid** rank:
- **keyword**: `fts @@ websearch_to_tsquery('simple', query)` ranked by `ts_rank`.
- **semantic**: `embedding <=> embed(query)` cosine nearest (when query embeds + rows have vectors).
- merge by reciprocal-rank fusion, dedupe by id, top-k. Pure `fuseRankings(ftsHits, vecHits, k)` is unit-tested; the two queries run via Supabase RPC or two selects (RLS auto-scopes to the user).

## 5. Surfaces

- **My Work** — `app/history/page.tsx`: list the user's `memory_items` (newest first) + a search box over `searchMemory`. Each item links back to its `source_ref`.
- **Context injection** — when a user starts a new model/research task, `recallForContext(user, entity, k=3)` pulls their most relevant prior items and prepends a compact "你此前的相关工作：…" block to the model/LLM prompt (server-side, before compute).
- **`ModelShell.historyRail`** (B's slot) — mounts a compact "我的历史 · <model>" list of the user's recent runs for that model.

## 6. Architecture / data flow

```
successful /api/dcf|compute|report|search ──► buildMemoryItem (pure) ──► saveMemory(embed) ──► memory_items (RLS self)
new task start ──► recallForContext(user,entity) ──► top-k prior items ──► injected into compute prompt
/history page + ModelShell.historyRail ──► searchMemory (fts ⊕ vector) ──► user's own items only
```

## 7. Testing (TDD)

- `buildMemoryItem` pure: model-run/report/search → correct `{kind,title,content,source_ref}`.
- `fuseRankings` pure: RRF merge/dedupe/top-k over fixture hit lists.
- `saveMemory`: injected fake `embed`+fake client → inserts row with user_id from session; embed failure → row with null embedding, no throw; **write failure never propagates** to the caller's result.
- RLS integration (with A's harness): user B cannot read user A's `memory_items` (live check like A's usage isolation).
- `recallForContext`: returns only the caller's items, top-k, empty when none.

## 8. Out of scope (YAGNI)

Shared/cross-user memory (private-only for v1 — umbrella decision); memory editing/deletion UI (v2; rows cascade on account delete); re-embedding on model change; the FTS5 backend research cache (that's C's infra, separate). Embedding cost is bounded (one small embed per saved item + per recall query).
