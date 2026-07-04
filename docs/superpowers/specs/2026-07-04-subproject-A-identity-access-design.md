# Sub-project A Design — Identity & Access (权限管理)

- **Status:** Design (2026-07-04). Part of the [osbornmodel platform umbrella](2026-07-04-osbornmodel-platform-umbrella-design.md). Foundation sub-project — B/C/D depend on it.
- **Goal:** replace the single shared password with **real accounts + tiered access**: Supabase Auth (email + Google), per-user `profiles.tier/role`, `entitlements` gating which models/skills unlock, enforced both at the edge (middleware) and server-side (per-route guard).

## 1. Scope

**In:** Supabase Auth wiring (`@supabase/ssr`), `profiles`/`entitlements`/`usage` tables + RLS + signup trigger, `proxy.ts` swap to Supabase session gate, `auth-server.ts` → Supabase user + `assertEntitled` guard, login/account/admin UI, retire shared-password.
**Out (later sub-projects):** memory tables (D), search quota *consumption* logic (C uses `usage`, but A only creates the table + a `checkQuota` stub), the component decomposition (B). Billing (manual tier-setting only).

## 2. Prerequisite (user action)

Provisioning the Supabase project needs the user's Supabase account (I can't create it without credentials — same pattern as DNS). **User creates a new Supabase project `osbornmodel`** (or authorizes access) and provides: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. The schema below ships as migrations we run against it. Everything else in this spec is implementable once those three values exist.

## 3. Data model (Supabase Postgres)

```sql
-- profiles: one row per auth user, auto-created on signup
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  tier text not null default 'free' check (tier in ('free','pro','admin')),
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now()
);

-- entitlements: which resource a tier unlocks ('*' = all resources of that kind)
create table entitlements (
  tier text not null,
  resource_kind text not null,          -- 'model' | 'skill'
  resource_id text not null,            -- e.g. 'dcf', 'dc-platform', or '*'
  primary key (tier, resource_kind, resource_id)
);

-- usage: per-user, per-period counters (C consumes; A only creates + reads)
create table usage (
  user_id uuid references auth.users(id) on delete cascade,
  period date not null default current_date,
  searches int not null default 0,
  computes int not null default 0,
  primary key (user_id, period)
);
```

**Default entitlements matrix (adjustable — seed migration):**

| tier | unlocks |
|---|---|
| free | `model:dcf`, `skill:*` (browse), dashboards view |
| pro | `model:*`, `skill:*` (all model studios) |
| admin | `model:*`, `skill:*` + admin console |

**Signup trigger:** `on auth.users insert → insert into profiles(id) values(new.id)` (default free/user).

**RLS:** `profiles` — self-select, admin-update (via a `is_admin()` security-definer fn). `entitlements` — read-only to all authenticated. `usage` — self-only (`user_id = auth.uid()`). Every policy gets a test (§7).

## 4. Auth wiring (`@supabase/ssr`)

- **Client** (`lib/supabase/client.ts`): `createBrowserClient` for the login/account UI.
- **Server** (`lib/supabase/server.ts`): `createServerClient` bound to `next/headers` cookies — used by SSR pages + API routes.
- **Middleware** (`proxy.ts`): replace the cookie-existence check with `@supabase/ssr`'s `updateSession` pattern — refreshes the Supabase session cookie and redirects unauthenticated page requests to `/login`, returns 401 for `/api/*`. (On Vercel, middleware **can** read env — the old EdgeOne caveat in the current `proxy.ts` comment no longer applies; note removed.) Still passes `/login` + `/api/auth/*` + Supabase's `/auth/callback`.

## 5. Server guard (defense in depth)

`lib/auth-server.ts` is rewritten to Supabase, **keeping the call-site surface small**:
```ts
export async function currentUser(): Promise<{ id: string; tier: string; role: string } | null>
// verifies the Supabase session server-side and joins profiles; null if unauthenticated.

export async function requireUser(): Promise<User>          // throws/returns 401 helper
export async function assertEntitled(resourceKind, resourceId): Promise<User>
// currentUser() + entitlement check ('*' wildcard aware); throws a 401/403-shaped error if not allowed.
```
The ~14 API routes swap `if (!(await isAuthenticated())) return 401` for `const user = await requireUser()` (or `assertEntitled('model','dcf')` on model-compute routes). A thin `isAuthenticated()` alias is kept temporarily so the swap can be incremental and tested route-by-route.

## 6. UI

- **/login**: email/password + "Continue with Google" (Supabase OAuth). Replaces the passphrase form.
- **/auth/callback**: OAuth code-exchange route (Supabase standard).
- **/account**: shows email, tier, (for admin) a link to the admin console; logout.
- **/admin** (admin-only, guarded by `role='admin'`): list users, set tier/role. Minimal table.
- **Locked-resource UX**: `assertEntitled` failures on a page render an **upsell** panel ("此模型需要 Pro") instead of the studio — the reusable component B will slot into `ModelShell`.

## 7. Testing (TDD)

- **RLS policy tests** (against a test Supabase or pgTAP-style): a user cannot read another user's `usage`; non-admin cannot update `profiles.tier`; entitlements readable by any authed user.
- **Guard unit tests**: `assertEntitled` — free user allowed `model:dcf`, denied `model:pitch`; pro user allowed via `*`; unauthenticated → 401; wildcard resolution.
- **Middleware tests**: unauth page → redirect `/login?from=`; unauth `/api/*` → 401; authed → pass; `/login` + `/auth/callback` always pass.
- **Signup trigger test**: creating an auth user creates a `profiles` row with default free/user.
- **Route swap regression**: each converted API route still 401s when unauthenticated and 200s when authed+entitled (mock Supabase session).

## 8. Rollout

1. User provisions Supabase project + gives 3 keys → set in Vercel env + backend `.env`.
2. Run migrations (schema + RLS + seed entitlements + trigger).
3. Seed the owner as `admin` tier.
4. Ship auth wiring + middleware swap + guard; convert routes incrementally (alias keeps old ones working until each is migrated).
5. Retire `APP_PASSWORDS`/HMAC path (keep a `DEV_SHARED_PASSWORD` fallback flag for local only).
6. Verify: unauth → login; Google login works; free user sees DCF but Pitch is locked; admin can promote a user to pro and the lock lifts.

## 9. Out of scope / YAGNI

Password reset emails (Supabase provides the flow; wire later), MFA, org/teams, Stripe (tiers set manually by admin), rate-limit tuning (C owns quota consumption).
