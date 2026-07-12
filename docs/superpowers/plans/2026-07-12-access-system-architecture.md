# OsbornModel — Production Readiness / Access System: Technical Architecture + ADR-006..010

Status: CTO architecture, gates the Readiness Increment Execution Contract
Date: 2026-07-12
Author: Fable 5 (CTO)
Upstream: approved Spec `PRODUCT_UPGRADE_SPEC_MODEL_VERSIONING_RUN_HISTORY.md` §6.0/§8.0/§13
(Production Readiness Increment), owner decisions 2026-07-12 (Q3 taxonomy, three-user matrix,
bootstrap-by-immutable-ID, retire legacy entitlements, CLI-first NL admin).
Baseline: `main @ 1d3c97e`. Grounded in the real access code, not the spec alone.

## 1. Verified constraints (read from source at baseline)

| Fact | Source | Consequence |
|---|---|---|
| Current authz is **tier-based** (`free/pro/admin`) with `'*'` wildcard, evaluated by `isEntitled(rows, tier, kind, id)` reading the `entitlements` table | `lib/access/entitlements.ts`, `lib/auth-server.ts:assertEntitled` | Owner item 7: this engine must be REMOVED from the request path in the same increment; no dual engine |
| `resolveUserWith` reads `profiles.{tier,role}`; `role` defaults `"user"`, `tier` defaults `"free"` | `lib/auth-server.ts:14-19` | New model replaces `role` domain with `admin|owner` and adds lifecycle `status`; `tier` column retired from the authz path |
| Gate is a pure `decideGate(pathname, hasSession)`; public prefixes `/login`, `/auth/callback`, `/api/auth/` | `lib/access/gate.ts` | Pending-account isolation adds a lifecycle check ABOVE resource authz, reusing this seam |
| Auth is Supabase email/password; **only ONE account exists** (confirmed, email provider), no self-serve signup surface, Google provider disabled server-side | diagnosis 2026-07-12 (read-only Auth query, sanitized) | Two of the three approved identities DO NOT EXIST yet — bootstrap is blocked on account creation (owner action); Google button is separately broken |
| Migrations are plain numbered SQL with RLS `user_id = auth.uid()`; `0003` auto-creates a `profiles` row on signup | `supabase/migrations/000{1,3,4}.sql` | New migration `0005` follows the convention; signup trigger must set `status=pending` |
| Compute/run authz calls `assertEntitled("model", modelId)` | `app/api/models/[modelId]/compute/route.ts` (+ Inc 1 run metadata) | The new grant service is a drop-in replacement behind the same `assertEntitled` signature |

## 2. Diagnosis outcome (Production Readiness, spec §13 step 1) — root cause CLASSIFIED

Infrastructure is healthy (all Supabase env present in prod; fake-credential probe returns a clean
401; prod runs the Supabase-auth build, not the legacy APP_PASSWORD build). The login failure is
**account-level, not config**:
- **Only one account exists** in Supabase Auth (the owner/admin, confirmed). The other two approved
  users were never created — there is no self-serve signup surface, and `mailer_autoconfirm=false`.
- The "使用 Google 登录" button is wired but the Google provider is **disabled** server-side ⇒ dead path.
- The login route collapses every failure into one generic 401, which hid the above.

This makes the Readiness Increment's fix **config/surface-shaped, not a rewrite**: expose an
approval-gated registration + recovery surface, fix/hide Google, distinguish auth error shapes, and
build the grant-based access system. Account creation for the two missing users is an **owner action**
(blocked item, reported separately).

## 3. Architecture decisions (ADR-006..010)

### ADR-006 — Grant-based authorization replaces tier entitlements (single engine)

- New pure core `lib/access/authz.ts`: `resolveEffectiveAccess(grants, subject, resourceKind, resourceId)`
  → boolean, **default-deny**, `effect: allow|deny` with **deny-precedence**, no implicit wildcard
  for the launch cohort (explicit grants only per owner Q3). Categories resolve via
  `model_category_memberships`; a `model_category` grant expands to its member models deterministically.
- `assertEntitled(kind, id)` keeps its signature but its body switches from `isEntitled(entitlements,tier,…)`
  to `resolveEffectiveAccess(grants,…)`. **`entitlements` table + `isEntitled` are deleted from the
  request path in the SAME migration/PR** (owner item 7) — no code path may consult tier wildcards.
  **TWO consumers must be retired (checker S1), not one**: (a) `lib/auth-server.ts` `assertEntitled`,
  and (b) `lib/access/page-guard.tsx` which independently `import`s `isEntitled` AND reads
  `.from("entitlements")` directly — called by 5 page routes (`app/{pitch,dcf,dc-platform}/page.tsx`,
  `app/models/[modelId]/page.tsx`, `app/signals/group-effect/page.tsx`). The retirement guard test
  MUST ban BOTH `isEntitled` imports AND any `.from("entitlements")` select across `lib/`+`app/` — an
  import-only test would miss page-guard's direct table read and leave the dual engine alive.
  `profiles.tier` column **stays** (checker N3): it is still read by `lib/access/quota.ts`/`consume.ts`
  for rate-limits (NOT authz), so `AccessUser` keeps `tier`; bootstrap sets a sensible tier so
  owners/tester aren't silently capped at free-tier quota.
- **Resource-ID reconciliation before flipping the engine (RA-1 recon finding / test V21).** Three
  legacy routes assert non-canonical model IDs: `app/api/dcf/route.ts` + `dcf/recompute/route.ts`
  (`"dcf"`) and `app/api/pitch/route.ts` (`"pitch"`). The old `*` wildcard matched them; the new
  no-wildcard default-deny engine will 403 them for EVERYONE incl. owners. RA-1 MUST resolve this
  (remap to a canonical model ID, seed `dcf`/`pitch` as explicit resources, or confirm dead) — it is
  a named acceptance item, pinned by a regression test.
- Skills are authz resources of kind `skill`; a route/action guard `assertSkill(capability)` checks a
  `skill:<capability>` grant. The six launch capabilities: `model.run`, `run.read_own`,
  `run.export_own`, `access.manage`, `audit.read`, `run.read_all`.

### ADR-007 — Roles, lifecycle, and the immutable singleton Admin

- `profiles.role ∈ {admin, owner}` (nullable → no effective role); `profiles.status ∈
  {pending, active, rejected, disabled}`. Pending/rejected/disabled ⇒ zero effective grants,
  gate blocks below the resource layer (distinct from "not entitled"). **A MISSING profile row
  (trigger race/failure) resolves to `pending`/deny (checker N4), never to a default that grants
  access** — `resolveUserWith` must not fall through to permissive defaults.
- **Exactly one `admin`**, enforced by a partial unique index `CREATE UNIQUE INDEX one_admin ON
  profiles (role) WHERE role='admin'` (at-most-one). **Immutability is a separate guarantee (checker
  S2)**: the singleton index blocks a SECOND admin but NOT transfer/demotion of the existing one
  (admin RLS + the service-role client can UPDATE `role` across statements). Add a DB trigger
  `BEFORE UPDATE OR DELETE ON profiles` that REJECTS any change that sets `role` away from `admin` on
  the admin row or promotes another row to `admin` outside bootstrap — real immutability, not
  convention. Admin identity is set ONLY by the bootstrap process (ADR-009), never by signup metadata,
  NL, UI, or ordinary admin API. Transfer/demotion/deletion is forbidden this increment (later
  break-glass ADR).
- `owner` is an ordinary internal-beta user below admin; may use only granted resources; cannot manage
  identities/roles/grants unless the capability matrix grants `access.manage` (the two Owners get it;
  the shadow tester does not).

### ADR-008 — NL administration: parse → resolve → validate → preview → confirm → transact → audit

- The NL surface is **admin-only** (`assertSkill("access.manage")`) and is sugar over a typed policy
  API — the same API the deterministic CLI flags call. NL NEVER authorizes; it only proposes.
- Pipeline, each stage a pure/testable function: `parseIntent(text)` → allowlisted intent grammar
  (5 verbs: approve, reject, grant, revoke, list); `resolveTargets` → concrete user/resource IDs
  (ambiguity ⇒ rejected with candidates, no write); `validatePlan` → deny escalation/root-mutation/
  bulk beyond policy; `renderDiff` → before/after; `persistPlan` → `policy_change_plans` row
  (`status=pending`, plan_hash, base_policy_revision, idempotency_key, expiry); **explicit confirm**
  → `applyPlan` transactional (all grant/role writes in one tx) + `admin_audit_events` append.
- `parse`/`preview`/`validate` run with NO service-role mutation authority — enforced STRUCTURALLY
  (checker N1): only `applyPlan` receives the policy-service handle via injection; a test asserts the
  parse/preview/validate modules do not import `supabaseAdmin`/the service client. Only the confirmed
  `applyPlan` calls the narrow server policy service. Stale plan ⇒ `409 POLICY_REVISION_CHANGED`.
- `validatePlan` denylist is CONCRETE (checker N2, FR-A10), covered by the AC-A07 adversarial suite:
  reject any op that (i) targets the admin singleton (role/grant), (ii) is self-affecting for the
  acting admin, (iii) grants `access.manage`/`audit.read`/`run.read_all` beyond the two Owners,
  (iv) is a bulk/wildcard grant, or (v) demotes/transfers admin.
- **CLI-first**: `osbornmodel-admin` (or a `portal-v2/scripts/admin` node CLI) exposes the 5 verbs as
  deterministic flags AND an NL mode; a website may reuse the identical typed endpoints later.

### ADR-009 — Bootstrap by immutable Supabase user ID, idempotent & auditable, zero IDs in git

- Bootstrap reads immutable user IDs from a **gitignored local config** (`portal-v2/.access-bootstrap.json`,
  matched by the existing `**/.env.*`-style ignore — add an explicit `.gitignore` entry) OR environment
  variables (`ACCESS_BOOTSTRAP_ADMIN_ID`, `ACCESS_BOOTSTRAP_OWNER_IDS`, `ACCESS_BOOTSTRAP_TESTER_ID`).
  **No user ID is ever hardcoded in source, migration files, or fixtures** (owner item 6).
- The bootstrap is a **script, not a data migration with baked IDs**: `scripts/access/bootstrap.mjs`
  reads the config and upserts via the service-role client. **The profile role/status mapping MUST be
  `ON CONFLICT (id) DO UPDATE` (checker S3), NOT `DO NOTHING`** — the existing profile row already
  exists (created by the 0003 trigger), so `DO NOTHING` would skip it and leave the admin unmapped.
  `DO UPDATE` writing identical values is still idempotent (a re-run is a zero-net-change write).
  Net-new grant rows use `DO NOTHING`. The script verifies the one-admin invariant and is re-run-safe
  (proven by a re-run assertion + dry-run diff).
- GitHub evidence records only: counts, roles, redacted labels (`admin`, `owner-A`, `owner-B`,
  `tester`), and verification results — never the IDs.
- **Identity census (checker B1 — owner clarification pending).** Confirmed 2026-07-12: admin/root =
  `osbornhello@gmail.com` (the ONE existing Supabase account; its immutable ID is captured in the
  out-of-repo bootstrap secret, see below). `gilberthello@gmail.com` = a normal owner (account does
  NOT exist yet). The spec §25 says "cohort = admin + 2 owners = three people, no tester", but the
  owner's later matrix (§4 here) distinguishes 2 full Owners from 1 reduced-skill shadow tester —
  a genuine spec-vs-directive tension on COUNT. The permission MATRIX is unambiguous and approved
  (checker: PASS); only the identity LIST and count are pending. **Escalated to owner**: exact list
  of (owner-A, owner-B, tester) emails and whether the cohort is admin+2-owners (3 total) or
  admin+2-owners+1-tester (4 total). RA-1..4 proceed on synthetic IDs regardless; only RA-5 seeding
  is blocked on this list + account creation (owner-only).
- **Bootstrap secret location (checker S4 — corrected).** The config does NOT live in-repo: the
  ADR-009 draft claimed `.access-bootstrap.json` is covered by the existing gitignore, which is FALSE
  (`.gitignore` has only `.env*.local`/`.env`; `git check-ignore .access-bootstrap.json` → not
  ignored). It instead lives OUTSIDE the git tree at `~/.osborn/secrets/osbornmodel-access-bootstrap.json`
  (mode 600, alongside the existing osbornmodel secrets) — zero risk of a committed user ID. If a
  future increment needs an in-repo config, a mandatory explicit `.gitignore` entry + a test asserting
  `git check-ignore` passes is required.

### ADR-010 — `access_stage_policy` versioned config (not a rules engine)

- `access_stage_policies` is a versioned config ROW per stage (`internal_beta` now): `{signup_open:true,
  admin_approval_required:true, default_grants:none, admin_sees_owner_data:true (audited),
  owner_to_owner:denied}`. Future public-beta narrows admin visibility through a NEW versioned row +
  migration + owner approval — never a code branch on hardcoded user identities (owner item, spec FR-A14).

## 4. Data model (migration `0005_access_system.sql`, additive; retires entitlements from the path)

- `profiles`: ADD `status` (default `pending`). CHANGE `role` domain `user|admin`→`admin|owner`
  nullable — this is NOT purely additive (checker B2): the ONE existing row has `role='user'`
  (0001 default, never changed), so the new CHECK would BRICK the migration. 0005 MUST, in order:
  (1) drop the old CHECK/NOT NULL/default; (2) `UPDATE profiles SET role = NULL WHERE role NOT IN
  ('admin','owner')` — a value-preserving data step that maps the legacy `user` row to a safe NULL;
  (3) add the new nullable `admin|owner` CHECK. The signup trigger (`0003`) updated to
  `status='pending', role=NULL`. §8.0's "map existing records explicitly and fail if the approved
  IDs cannot be reconciled" is satisfied WITHOUT baking IDs into the migration (owner item 6): the
  migration maps every existing row to NULL; the bootstrap (ADR-009) then sets the admin ID and
  VERIFIES the one-admin invariant, failing closed if reconciliation is impossible.
- `resource_categories` (kind, category_id, name, status, policy_revision) + `resource_category_memberships`
  (category_id, resource_kind, resource_id, effective_at) — Model categories for launch; App/Skill
  taxonomies seeded from Q3.
- `access_grants` (subject_user_id, resource_kind, resource_id, effect, origin, policy_revision,
  effective_at, expiry, granted_by, audit_event_id). RLS: owners read only their own grants; writes
  service-role only, audited.
- `policy_change_plans` (plan_id, normalized_ops jsonb, plan_hash, actor, base_policy_revision, status,
  expiry, idempotency_key, confirmed_at). Raw NL prompt excluded/redacted.
- `admin_audit_events` (append-only: signup/login invariants, previews, confirmations, grant mutations,
  admin reads of owner data with purpose code, rollbacks).
- `access_stage_policies` (stage, config jsonb, policy_revision).
- Q3 seed data (stable IDs): Models = the 5 canonical manifest model IDs (never UI names); App =
  `osborn-model`; Skills = the 6 capabilities. Three-user matrix (ADR-009 config-driven, not baked):
  two Owners = app osborn-model + all 5 models + all 6 skills; tester = app osborn-model + all 5 models
  + {model.run, run.read_own, run.export_own} only.

## 5. Over-engineering review

REJECTED now (reinstatement trigger): grant inheritance trees / role hierarchies beyond admin>owner
(→ when a third role exists); NL grammar beyond the 5 verbs (→ owner adds a verb via ADR); a rules
engine for stage policy (→ never, it's config); break-glass admin transfer (→ separate ADR when needed);
app/skill CATEGORY tables populated beyond the flat launch set (→ when >1 app or grouped skills exist).
KEPT: default-deny, deny-precedence, single engine, immutable-ID bootstrap, full audit, plan/confirm.

## 6. Increment decomposition (Execution Contracts, dispatched after this merges)

Sequential, each own branch/PR/cross-review/CTO-final/proof:
1. **RA-1 migration + grant engine**: `0005` migration (rehearsed on an ISOLATED/preview DB only —
   never prod), `authz.ts` grant engine, retire `entitlements`/`isEntitled` from the request path,
   `assertEntitled` swap, RLS matrix tests (admin/owner-A/owner-B/pending/anon/service-role).
2. **RA-2 auth surface**: approval-gated registration + email verification + recovery; pending-by-default;
   distinct auth error shapes (fix the generic-401 masking); fix or hide the Google button.
3. **RA-3 admin API + audit**: typed policy endpoints (approve/reject/grant/revoke/list), admin
   owner-data inspection with purpose-coded audit, `admin_audit_events`.
4. **RA-4 CLI + NL admin**: the 5-verb CLI (deterministic flags + NL mode), parse→preview→confirm→apply,
   adversarial prompt suite (AC-A07), idempotency/stale-plan (AC-A08).
5. **RA-5 bootstrap + verification**: `bootstrap.mjs` (idempotent, config-driven), the three users
   verified able to log in with exactly their matrix — **gated on the two missing accounts existing**.

RA-1..4 do NOT need the missing user IDs (they're parameterized/tested with synthetic IDs). RA-5 and
the internal-shadow start are blocked on owner account creation + the bootstrap config + the B1 census.

**RA-1/RA-2 conflict boundary (recon-confirmed, to keep them parallel):** RA-1 OWNS all of
`lib/auth-server.ts` (`resolveUserWith` gains `status`; `assertEntitledWith` body swap; `fetchGrants`;
`assertSkill`), the `0005` migration incl. the `status` column + `0003` trigger change, and the
`entitlements`/`page-guard` retirement. RA-1 STAYS OUT of `lib/access/gate.ts`/`proxy.ts`. RA-2 owns
the gate/proxy lifecycle-isolation, the auth-surface routes (register/recover/reset), the error
taxonomy, and hiding the Google button — and only READS `status`, never editing `resolveUserWith`.
This eliminates the one HIGH-overlap file. RA-3 owns the admin API and repurposes/removes
`app/admin/page.tsx`'s dead `setTier` + the `role==="admin"` check that breaks under the new domain
(checker N6).

## 7. Stop lines (owner-gated, unchanged)

No production migration (RA-1 rehearses on isolated/preview DB only). No GA. No OsbornPA/Alpha. No npm
release. No repo rename. No real user ID in GitHub/logs/proof. Production data writes + GA + the
production run of `0005` require renewed owner approval at the §17 gate.
