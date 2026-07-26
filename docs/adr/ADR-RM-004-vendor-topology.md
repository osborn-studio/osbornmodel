# ADR-RM-004: Vendor Topology — keep Vercel and Supabase; do not consolidate OsbornModel onto a single host

**Status:** Accepted (owner asked the question 2026-07-26; this ADR records the assessment and the decision)

**Supersedes/relates:** ADR-RM-001 (runtime platform), ADR-RM-003 (SQLite bridge). Constrains the RM-3 database decision.

## Context

RM-2's stated goal is precise: **`osbornmodel.com` must stop depending on the Mac mini for backend services.** During the RM-2 shadow-deployment phase the owner raised a reasonable architectural question:

> Tencent CVM + Tencent PostgreSQL versus Vercel + Supabase is not much of a difference. What if I just Docker-package the backend locally and deploy it to the Tencent Lighthouse instance — no Vercel, no Supabase?

Two distinct proposals are bundled in that question, and they have very different cost/benefit:

1. **Containerise `research-backend` and run it on the Lighthouse instance.** — This *is* RM-2, and it is already substantially done (image built, staged and cold-start verified on `lhins-hok407rj`).
2. **Also replace Vercel and Supabase with self-hosted equivalents on the same box.** — This is a separate, much larger migration.

## Decision

**Proposal 1: proceed (already in flight). Proposal 2: rejected for now, and explicitly out of RM-2 scope.**

### Reason 1 — replacing Vercel/Supabase advances the stated goal by zero

Measured coupling on `portal-v2` at `origin/main` (2026-07-26):

- **10** route files call `proxyBackend` — this is the entire Mac-mini dependency surface.
- Vercel and Supabase are cloud services already. They have never run on the Mac mini.

Therefore migrating them off Vercel/Supabase removes **no** Mac-mini dependency. The Mac dependency is 100% contained in `research-backend`, which RM-2 is already relocating.

### Reason 2 — consolidation recreates the single point of failure RM-2 exists to remove

RM-2's premise is that a production path depending on one machine is unacceptable. Putting the portal, the database and the backend on one Lighthouse instance reproduces that premise in a better data centre — it does not remove it.

**Live evidence from the same day:** the Lighthouse instance was rebooted for a RAM/disk upgrade (2 GiB→8 GiB, 40 GB→80 GB). Under the current topology that reboot affected nothing user-facing. Under a consolidated topology, `osbornmodel.com` — landing page, login, portal and API — would have been entirely dark for the duration.

Current topology provides three independent failure domains (Vercel / Supabase / backend). Consolidation collapses them to one.

### Reason 3 — Supabase is not "a database"; it is the access-control layer

Measured coupling on `portal-v2`:

- **14** files import Supabase.
- The authorization stack built on it: `lib/auth-server.ts` plus `lib/access/{authz,consume,gate,page-guard,policy-service,quota,safe-redirect}.ts`.
- Tables carrying product-critical state: `access_grants`, `access_stage_policies`, `admin_audit_events`, `profiles`, `usage`, `memory_items`, `resource_category_memberships`.

Replacing Supabase means reimplementing authentication, session handling, row-level authorization, quota and audit. **This is precisely the layer where this portfolio's most expensive defects have occurred:** the anon-key-readable `agent_files` production exposure, the `privilegedAuth()` any-authenticated-session finding, and migrations 0018/0019. Rebuilding that layer re-runs that risk for no gain against the stated goal.

### Reason 4 — Vercel's replaceable surface is small here, but not free

This project has **0** Vercel cron jobs (unlike `osborn-pa`), so the cron coupling is absent. What self-hosting would still require us to own: automatic TLS and CDN, preview deployments, **single-command rollback** (exercised on 2026-07-25 via `vercel alias set` during the PA #72 rollback rehearsal), and zero-downtime deploys. On a 2-vCPU box, Next.js SSR under load also competes with Postgres and the research workload for CPU.

## The genuine simplification the question surfaced — carry it into RM-3

The valuable idea inside the owner's question is not "replace Supabase"; it is **"stop adding vendors."** RM-3 currently plans to provision **TencentDB PostgreSQL**, which adds a new bill, a new region, and a CCN attachment so the Lighthouse instance can reach it on the internal network (Singapore TencentDB offers no public endpoint).

But a managed PostgreSQL **already exists and is already paid for**: the Supabase project that `portal-v2` uses today.

| | New TencentDB PostgreSQL | Reuse existing Supabase Postgres |
|---|---|---|
| Additional bill | yes | **none** |
| CCN attachment required | yes | no |
| Additional operational surface | +1 database to back up, patch, monitor | **none** |
| Network path | in-region, internal | Singapore → Supabase region (latency to measure) |
| Connection limits | dedicated | shared with the portal; pooler limits to verify |
| FTS parity work | identical either way (`pg_trgm`/`tsvector` rewrite of the FTS5 trigram behaviour) | identical |

**Decision for RM-3:** evaluate reusing the existing Supabase Postgres *before* provisioning TencentDB. Provision TencentDB only if measured latency, connection limits, or data-governance separation rule the reuse out. The FTS5→PostgreSQL parity work (baseline `corpus-parity.json`, sha `dad571e4…`, 17 queries) is unchanged by this choice and remains the real difficulty — not the data volume, which is under 8 MB.

## Consequences

- RM-2 scope is unchanged: relocate `research-backend` only. Vercel and Supabase stay.
- RM-2's acceptance criteria remain valid — "the Mac can be powered off for 72 hours" is fully achievable without touching Vercel or Supabase.
- RM-3 gains an explicit evaluation step (reuse Supabase Postgres vs provision TencentDB) that may remove a planned vendor addition entirely.
- The consolidation idea is **not dismissed permanently**. If the motivating goal changes — for example to full self-sovereignty or removal of dependence on non-domestic providers — that is a legitimate objective, but it must be scoped as its own project with its own security review of the reimplemented auth layer. It must not be absorbed into RM-2, whose goal is narrower and nearly met.

## Evidence

- `portal-v2`: 10 `proxyBackend` route files; 14 Supabase-importing files; `vercel.json` crons = 0. Measured 2026-07-26 against `origin/main`.
- Lighthouse `lhins-hok407rj` reboot for the bundle upgrade, same day, verified via `uptime` after the change (LUKS auto-unlock survived it — see execution ledger).
- Rollback capability exercised 2026-07-25 (`osborn-pa` PR #72 production rollback rehearsal).
