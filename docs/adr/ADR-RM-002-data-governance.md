# ADR-RM-002: Data Governance for the Cloud research-backend

- Status: Accepted at Gate B0 (2026-07-26); **platform-specific facts affected by the
  2026-07-26 Tencent pivot — see coherence note below.**
- Date: 2026-07-26
- Deciders: Owner (Gate B0); drafted by RM-2 maker, independently reviewed by Codex
- Plan authority: `2026-07-26-osbornmodel-rm2-cloud-backend-deployment.md` (sha `027f2125`), Section 7 Step 2

> **Coherence note — Tencent pivot (2026-07-26T08:09Z, ADR-RM-001).** The owner
> repointed the platform from Render/Oregon to **Tencent Cloud CVM, ap-singapore**.
> This changes two governance facts stated below, which are otherwise carried forward
> unchanged and are fully reconciled in a later PR (not silently rewritten here):
> 1. **Residency:** data at rest now lives in **Singapore** (Tencent ap-singapore),
>    **not** the United States (Render/Oregon). Every "United States / Oregon" residency
>    statement below should be read as **Singapore** under the active decision.
> 2. **Platform trust dependency:** the new processor/trust dependency is **Tencent
>    Cloud** (its security/compliance program, personnel-access controls), **not**
>    Render. The "no new human access" rule and the D3 residual-risk analysis apply
>    identically, with Tencent substituted for Render; re-verify Tencent's SOC 2/
>    personnel-access posture at Gate B1.
> 3. **Secret store:** "Render secret manager" → **Tencent Secrets Manager (SSM)**.
>    Encryption-at-rest control point → **CBS encrypted disk + CBS snapshots** (and COS
>    encrypted bucket for backups).

## Context

Moving `research-backend` from the owner's Mac mini to Render (per
ADR-RM-001) moves data the owner previously held on personal hardware onto a
managed platform. This ADR defines the enforceable policy: who and what may
touch each class of data, where it lives, how long it lives, and how it dies.
"Enforceable" means every rule below names its enforcement point (platform
setting, code path, CI check, or ledger event) — not intent.

## Foundational rule: no new human access

**Cloud migration grants no new customer-side human access by default.** The
set of humans the owner can authorize to read research inputs, generated
reports, credentials, or logs after RM-2 is exactly the set who could
before: the owner. No reviewer, agent operator, or collaborator gains
standing access because the backend moved. Owner-initiated support requests
that expose data are granted case-by-case, time-boxed to that incident, and
recorded in the RM-2 ledger. Enforcement: the Render workspace has a single
human member (the owner) with 2FA; agents interact only through
Bearer-scoped HTTP or CI identities; any workspace-membership change is an
owner-gated event.

Honest boundary of this rule: moving off owner hardware adds the platform
operator (Render) as a new trust dependency. Render personnel operate the
infrastructure under Render's own internal controls and compliance program;
this ADR cannot make that access technically impossible, because RM-2 adds
no application-level encryption. This is an accepted, documented residual
risk: it is bounded by platform-side encryption at rest, by the small D3
footprint, and by the D3 rule below; it is reviewed at Gate B1 by checking
Render's then-current security/compliance statements (SOC 2 status,
personnel-access policy) and recording a ledger row. If a specific client
engagement's confidentiality terms forbid processor access of this kind,
that engagement's material must not enter the backend (D3 intake rule) until
RM-3 adds application-level encryption or a contractual DPA path.

## Data classes

| Class | Examples | Sensitivity |
|---|---|---|
| D1 Public research | Corpus documents from public sources (EDGAR, cninfo, web search results), FTS index derived from them | Low |
| D2 Personal research | Owner's own queries, notes, job titles/inputs reflecting the owner's investment interests | Medium |
| D3 Client-confidential inputs | Any job input or uploaded material identified as originating from a third party under confidence | High |
| D4 Generated reports | Report HTML, sections, DCF/pitch/diligence outputs (embed D2/D3 content) | Inherits highest embedded class |
| D5 Credentials | Backend Bearer token, provider API keys (LLM + search), platform tokens | Critical |
| D6 Logs and telemetry | Request logs, job status transitions, correlation IDs, probe results | Must stay metadata-only |

Single-owner boundary (today): D1-D4 are readable and writable only by the
owner, via the Vercel BFF session or direct Bearer calls; the backend service
identity reads/writes all of them by construction (single SQLite file).

Future tenant boundary (RM-3+ design constraint, adopted now): every job,
section, report, and corpus row is conceptually owned by a tenant; today
there is exactly one tenant (the owner). No RM-2 feature may be built that
assumes cross-tenant readability. Any future multi-tenant work must add a
tenant discriminator and per-tenant authorization before onboarding a second
identity; D3 additionally requires per-engagement segregation.

## Region and residency

All data at rest (SQLite database, disk snapshots, backup exports held by
the platform) resides in the United States (Render, Oregon). Backup copies
exported by the owner may additionally reside on owner-controlled storage
(Mac/SSD) as today. Data in transit leaves the region only as provider API
calls (below). Changing the storage region is an owner-gated decision that
reopens this ADR.

## Encryption

- In transit: TLS ≥ 1.2 on every hop — browser→Vercel, Vercel→backend
  (HTTPS origin, Bearer), backend→providers (HTTPS only; no plaintext
  listener beyond the platform's TLS-terminating proxy). Enforcement: the
  backend binds only behind Render's TLS edge; CI keeps `/health`+`/ready`
  as the only unauthenticated routes (PR #26 fail-closed contract).
- At rest: Render persistent disks and their daily snapshots are encrypted
  at rest (platform statement, `render.com/docs/disks`, read 2026-07-26).
  Owner-side backup exports are stored on encrypted volumes (APFS/FileVault
  or equivalent). No application-level encryption is added in RM-2; if D3
  volume grows materially, application-level encryption becomes an RM-3
  agenda item.

## Secrets: ownership and rotation

- Owner of record for every D5 credential: the owner. Agents never hold
  long-lived copies.
- Storage: only in the Render secret manager (environment variables /
  secret files) and the issuing provider's console. Never in Git, chat,
  osstack events, command arguments, logs, or CI variables beyond the
  minimum deploy credentials.
- Rotation: full rotation into the platform secret manager at Gate B2
  (before shadow start); Mac-era credentials survive only through the
  bounded rollback window and are revoked at Task 9 Step 2. Steady-state
  rotation cadence: every 180 days or immediately on suspicion of exposure,
  whichever comes first. Each rotation appends a ledger row (names and
  dates only, never values).
- Enforcement: secret-scan CI steps (PRs #28/#29) stay required; the
  container contract (Task 4) forbids source-time secrets in the image.

## Retention and deletion

| Class | Retention | Deletion path |
|---|---|---|
| D1 | Indefinite while useful; prunable at will | Corpus delete via storage port; FTS rows drop with source rows |
| D2 | Indefinite (owner's own material), owner may delete any job/report | Job/report delete via API; verified by row-count in next backup inventory |
| D3 | Per engagement; default: delete within 30 days of engagement end or on client request, whichever is earlier | Same mechanism as D2, plus a ledger row recording the deletion date and scope (no content) |
| D4 | Follows the highest embedded class (D3-embedding reports follow D3) | Same as above |
| D5 | Until rotation/revocation | Provider console revocation + platform secret removal, ledger row |
| D6 | 30 days rolling maximum in platform log retention | Platform log expiry; no long-term log archive in RM-2 |

Deletion mechanics (stated honestly because SQLite makes them true):

- Row deletion alone leaves residual content in SQLite free pages and in
  the WAL file. The required D3 deletion procedure is therefore, in order:
  (1) delete the rows; (2) `PRAGMA wal_checkpoint(TRUNCATE)`; (3) `VACUUM`
  (rebuilds the database file without freed content); (4)
  `PRAGMA wal_checkpoint(TRUNCATE)` again and confirm the `-wal` file is
  zero bytes, so no pre-vacuum page images survive in the WAL; (5) take a
  fresh `rm2:backup` export. Verification is a content probe run against
  BOTH the live database file family (main file via query + raw substring
  scan, `-wal` confirmed zero-length) and the fresh export — an FTS query
  plus a raw byte-level substring scan for an agreed identifying token must
  return nothing. Row counts alone are not accepted as deletion evidence.
- Copies made before the deletion outlive it: (a) owner-held backup exports
  age out under the rolling ≤35-day policy below, which the owner fully
  controls and can accelerate by deleting exports early; (b) Render's
  automatic disk snapshots are retained "at least 7 days" — a platform
  floor with no published ceiling and no owner-side deletion control. The
  actual snapshot retention ceiling must be confirmed with Render at Gate
  B1 and recorded in the ledger.
- The D3 deletion promise to a client is therefore, exactly: immediate
  application deletion with verified file-level scrubbing; owner-held
  backup extinction within 35 days (sooner on request); platform snapshot
  extinction per the platform's retention schedule as confirmed at Gate B1.
  No stronger promise may be made while the bridge is on platform-managed
  snapshots.

## Backups: retention and destruction

- Mechanisms: (a) Render automatic daily disk snapshots (platform-held,
  encrypted, retained at least 7 days, not owner-exportable); (b)
  `rm2:backup` online-backup exports pulled over authenticated HTTPS to
  owner-controlled encrypted storage.
- Owner-held export retention: rolling 35 days — 7 daily + 4 weekly copies;
  older exports are deleted. The pre-cutover final Mac backup is retained
  until Gate C2 acceptance, then folded into the same rolling policy.
- Destruction: owner-held exports are deleted from encrypted storage;
  platform snapshots expire on their schedule. Decommissioning the Render
  disk (platform exit) requires a final verified export plus disk deletion,
  recorded in the ledger.
- Backup contents are D1-D4 in one file and inherit D3 handling whenever
  any D3 row exists in the database.

## Log redaction

Logs and telemetry (D6) carry metadata only: timestamps, route names,
status codes, latency, job IDs, correlation IDs, truncated error types.
Never: request/response payloads, prompts, report bodies, corpus text,
credentials, or full provider URLs containing keys. Enforcement: existing
typed-error logging conventions; the Task 5 synthetic-proof workflow is
explicitly forbidden from printing credentials or response bodies; codex
review of every RM-2 PR checks for payload logging as a P1.

## Access audit

- Platform audit logs are a Render Pro-workspace feature and are not
  available on the Hobby workspace selected in ADR-RM-001. On Hobby, the
  compensating controls are: exactly one workspace member (the owner, with
  2FA), owner-held credentials, and ledger rows for every owner-initiated
  access-relevant event (support grants, membership changes, secret
  changes). Adding any second human to the workspace REQUIRES upgrading to
  a Pro workspace first, so platform audit logs exist before shared access
  does; that upgrade cost lands inside the ADR-RM-001 ceiling review.
- Programmatic access is observable through D6 request logs (Bearer-scoped
  routes + correlation IDs).
- The RM-2 ledger (`docs/evidence/rm2/EXECUTION_LEDGER.md`) remains the
  append-only audit spine: rotations, deletions, incident grants, backup
  drills, and monitor silences all get rows. Absence of a row means the
  event did not happen or is a policy breach — there is no third state.

## Provider model-training and data-sharing settings

Backend payloads (D2/D3 content inside prompts and search queries) leave the
boundary only as provider API calls. Before Gate B2 (secret rotation), the
owner verifies each active provider against the pass/fail criteria below, in
the provider's own console/policy pages; each verification gets a ledger row
(provider, criterion results, date). This is a gate, not a survey: a
provider that fails a criterion is restricted or removed before shadow
start.

Pass/fail criteria, by the highest data class the provider may receive:

| Criterion | Required to receive D2/D3/D4-derived content | If failed |
|---|---|---|
| Training | API traffic not used for model training (default or verified opt-out) | Provider restricted to D1-only queries or removed |
| Retention | Documented API-data retention with a stated bound of ≤30 days, or a stricter/zero-retention option enabled | D3 prohibited; D2 allowed only with owner's explicit ledger-recorded acceptance |
| Human review | Human access limited to documented abuse/safety review | D3 prohibited |
| Subprocessors | Publicly listed subprocessors or equivalent disclosure | D3 prohibited |

Application per provider (verify — do not assume — at Gate B2):

- Anthropic and every OpenAI-compatible gateway: the criteria apply in
  full. For each configured base URL, first identify the concrete vendor
  behind it; an unidentifiable or unverifiable vendor fails all criteria
  and is limited to D1. These providers receive prompts that embed D2/D3,
  so they sit at the strictest tier.
- Tavily and Brave Search: receive search queries, which are D2 (they
  reveal research interests). The training and retention criteria apply to
  query data; a failure limits that provider to D1-generic queries. D3
  content must never be pasted into search queries — enforced by prompt/
  pipeline construction and reviewed as part of Task 5.
- DuckDuckGo, EDGAR, cninfo: unauthenticated public-data fetches with no
  account data path; queries are still treated as D2 and must not carry D3
  content.

Any provider change (new base URL, new vendor) repeats this verification
before first production use, with a new ledger row.

## Incident notification

- An incident is: suspected credential exposure, unauthorized access to
  D2-D5, data loss/corruption, monitor-confirmed outage beyond the
  ADR-RM-001 outage budget, or a platform breach notice affecting the
  workspace.
- The operator (agent or human) records a ledger row within 24 hours of
  detection and notifies the owner immediately through the standing channel;
  containment (credential revocation, service stop) may precede
  notification but never replaces it.
- If D3 (client-confidential) data is plausibly affected, the owner decides
  on client notification; the default posture is notify the client within
  72 hours of confirmation.
- Every incident closes with a ledger row stating scope, containment, and
  any policy change.

## Consequences

- Gate B2 gains a concrete checklist: provider training-settings
  verification rows are prerequisites, not afterthoughts.
- Task 4's container contract and Task 5's monitoring inherit specific
  redaction and audit obligations from this ADR.
- The single-tenant simplification is documented as a boundary, so RM-3+
  multi-tenant work starts from an explicit constraint rather than an
  accident.
- This ADR is reopened by: region change, second human operator, second
  tenant, new provider class, or any incident whose closure demands a
  policy change.
