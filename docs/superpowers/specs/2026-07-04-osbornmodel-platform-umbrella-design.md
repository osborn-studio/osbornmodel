# Umbrella Design — osbornmodel.com Platform (Permissions · Search · Memory · Refactor)

- **Status:** Approved umbrella design (2026-07-04). Each sub-project gets its own spec → plan → TDD cycle.
- **Owner:** Osborn
- **Product:** osbornmodel.com = the runnable **financial models/skills** portal (`RE-Fund-AI/portal-v2` on Vercel `osborn-model`) + `research-backend` (Mac, via cloudflared tunnel).
- **Goal:** turn osbornmodel.com from a single-password demo into a **multi-user, tiered product** whose models run on **fresh data** (not stale LLM training), **remember each user's own work**, and are presented through a **clean, refactored UI** — the foundation for a future paid product.

## 0. Decisions locked (from brainstorming)

| Axis | Decision |
|---|---|
| Permission model | **中量**: real accounts (Supabase Auth email + Google OAuth) + roles/tiers (free/pro/admin) gating which models/skills unlock. Not full multi-tenant billing yet. |
| Memory scope | **Per-user private** output history, retrievable + injected as context. (Shared knowledge base = future, out of scope.) |
| Search form | **Both**: ① models auto-inject fresh data before compute; ② user-facing search box. All via the existing router + a new **DuckDuckGo** provider. |
| Refactor depth | **Incremental**: decompose god-components into focused units + unified shell/design-system; **keep existing model math**. Not a full rewrite. |
| Data layer | **New Supabase project `osbornmodel`** (cloud Postgres), reachable from both Vercel portal and Mac backend. |
| Build order | **A → B → (C ∥ D)**. |

## 1. Current state (baseline)

- **Portal** (`portal-v2`, Next.js 16, Vercel): **stateless** — auth is a shared password (`lib/auth.ts`: `APP_PASSWORDS` + HMAC cookie `rf_session`, gated in `proxy.ts`). No accounts, roles, or DB.
- **Models/skills display**: static `lib/hub-skills.json` (17 curated) + **god-components** — `components/DcfStudio.tsx` 977L, `DcPlatformStudio` 517L, `GroupEffectLedger` 447L, `ModelWorkbench` 368L, `MarketDashboard` 365L. Each mixes compute + form + charts + report in one file.
- **Compute/search**: `research-backend` (Node, Mac, port 8990, tunnel) already has a **search router** (`src/providers/search/*`: Brave web/news/context, AnySearch, SEC EDGAR, 巨潮, authority re-rank, FTS5 local store; `SEARCH_PROVIDER=router`). Used **only** by the research skills — the models (DCF, DC-platform, signals) do **not** fetch fresh data.

## 2. Shared foundation — Supabase (`osbornmodel`)

One new Supabase project is the identity + entitlements + memory layer for all four sub-projects. Reachable from the Vercel portal (server routes) and the Mac backend (service-role key).

**Schema (sketch — detailed in sub-project A's spec):**
```sql
-- identity & access
profiles      (id uuid pk = auth.users.id, tier text default 'free', role text default 'user', created_at)
entitlements  (tier text, resource_kind text, resource_id text)   -- which model/skill domains a tier unlocks
usage         (user_id uuid, period date, searches int, computes int)  -- tier quotas

-- per-user memory (sub-project D)
memory_items  (id uuid pk, user_id uuid, kind text,               -- 'model_run'|'report'|'search'
               title text, content jsonb, source_ref text,
               embedding vector(N), fts tsvector,   -- N = chosen embedding model's dim (pinned in D's spec)
               created_at timestamptz)
```
**RLS:** `memory_items`/`usage` are per-user (`user_id = auth.uid()`); `entitlements` is read-only public; `profiles` self-read, admin-write. Extensions: `pgvector` (semantic) + Postgres FTS (`tsvector`) for hybrid retrieval.

**Boundary note:** the Mac FTS5 store stays as **C's search-result cache** (infra, cross-user, ephemeral). D's per-user memory lives in **Supabase** (identity-co-located, RLS-protected). They never merge.

## 3. Sub-projects

### A · 权限管理 (Identity & Access) — the foundation
- **Auth**: Supabase Auth (email/password + Google OAuth). `proxy.ts` swaps the password check for a Supabase session guard; `lib/auth.ts` shared-password path retired (or kept as a dev-only fallback behind a flag).
- **Tiers/roles**: `profiles.tier` (free/pro/admin) + `entitlements` decide which model/skill domains a user can run. Locked resources render an **upsell** state instead of the studio.
- **Enforcement**: middleware (route-level) + a server-side `assertEntitled(user, resourceId)` guard on every model/compute API route (defense in depth — never trust the client).
- **Admin**: a minimal admin view to set a user's tier/role (admin-only).
- **Owns:** Supabase Auth wiring, `profiles`/`entitlements`/RLS, the guard util, login/account UI.

### B · 前端重构 (Refactor) — the permission-aware shell
- **Decompose** each model studio by responsibility (one file = one job): e.g. `DcfStudio.tsx` → `lib/models/dcf/compute.ts` (pure, unit-tested math — extracted verbatim, not rewritten) + `DcfForm.tsx` + `DcfCharts.tsx` + `DcfReport.tsx`, composed by a generic **`ModelShell`**.
- **Unified shell**: `ModelShell`/`SkillShell` render any model/skill consistently, **permission-aware** (reads A's entitlements → studio or upsell), with slots for C (fresh-data banner) and D (history rail).
- **Design system**: extract shared primitives (cards, tables, charts wrappers) so studios stop re-implementing UI.
- **Keep**: existing model numbers/behavior; golden tests pin outputs before/after the split.
- **Owns:** the component decomposition, `ModelShell`/`SkillShell`, design-system primitives, golden regression tests.

### C · 搜索引擎能力 (Fresh-data search)
- **New provider**: `DuckDuckGoProvider` in `research-backend/src/providers/search/` (free, keyless), wired into the router chain (general/fallback) alongside Brave/AnySearch.
- **Consumer ① model fresh-data pre-step**: a `research-backend` endpoint `POST /fresh-data {entity, fields}` that fetches latest price/financials/announcements via the router (authority-first) and returns structured, cited facts; the models (DCF/DC/signals) call it before compute and inject the facts into their inputs/LLM context.
- **Consumer ② user search box**: a portal `/search` route → backend router → cited results rendered in the shell; each search is written to the user's memory (D) and counted against `usage` (A's tier quota).
- **Owns:** DuckDuckGo provider + tests, the `/fresh-data` endpoint, model fresh-data injection, the `/search` UI, quota enforcement.

### D · 本站内容记忆 (Per-user content memory)
- **Write**: on every model run/report completion (portal API), persist a `memory_item` (kind, title, structured `content`, `source_ref`), embed it (via an embedding call) for hybrid retrieval.
- **Retrieve — browse**: a "我的历史 / My Work" view: list + hybrid search over the user's items.
- **Retrieve — context injection**: when a user starts a new model/research task, pull their top-K relevant prior items and add them to the model/LLM prompt ("上周你算过茅台…").
- **Owns:** the write hooks, embedding + hybrid retrieval query, the My-Work UI, the context-injection wiring. RLS keeps it private.

## 4. Dependencies & ordering

```
A (identity + Supabase data layer)
      │  provides: user, tier, entitlements, RLS'd tables
      ▼
B (permission-aware ModelShell/SkillShell + decomposed studios)
      │  provides: the shell slots C & D render into
      ▼
 ┌────────────┬────────────┐
 │ C (search) │ D (memory) │   parallel — independent features, share only Supabase + the shell
 └────────────┴────────────┘
```
Rationale: C's quotas and D's memory both key off A's `user_id`/`tier`; both surface inside B's shell. C and D touch disjoint code (backend search vs Supabase memory + history UI) → safe to parallelize once B lands.

## 5. Cross-cutting

- **Secrets**: Supabase `URL`/`anon`/`service_role` in Vercel env (portal) + Mac `.env` (backend); embedding + DuckDuckGo need no new keys (DDG keyless; embeddings via the existing LLM provider or a small model). Never in code/git.
- **Testing**: each sub-project TDD. A: RLS policy tests + guard unit tests. B: golden tests pinning each model's numeric output across the decomposition. C: provider unit tests (mocked fetch, like existing) + fresh-data endpoint. D: retrieval ranking tests + RLS isolation tests.
- **Rollout**: A ships behind the existing site (Supabase login replaces password gate) with admin seeded first. Each sub-project deploys independently (portal via Vercel, backend via tunnel restart).
- **Compute stays on the Mac backend**; Supabase is data/identity only — no heavy compute in Postgres.

## 6. Out of scope (YAGNI, revisit later)

Shared cross-user knowledge base (D is private-only for v1); billing/payments (tiers exist, but no Stripe yet — admin sets tiers manually); full rewrite/new design language (B is decomposition, not redesign); pulling the full 363-skill hub into the models site (stays curated); org/seat multi-tenancy.

## 7. Next step

Each sub-project gets its own detailed spec + implementation plan, built in order **A → B → (C ∥ D)**. Sub-project A's spec is written next.
