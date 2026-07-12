# OsbornModel Product Upgrade Spec: Model Versioning and Reproducible Run History

**Status:** Proposed for owner approval; implementation is not authorized by this document

**Amended:** 2026-07-12 by Fable 5 (CTO) under explicit owner authorization — six technical amendments; see Section 23 (Amendment Log). Product goals, journeys, and the acceptance promise are unchanged.

**Spec date:** 2026-07-12

**Audited baseline:** GitHub `main` at `88c946b556e8eab879a8eb5ce0bcc93f48f8b20a`

**Product:** OsbornModel

**Repository:** `gilosbornhello/re-fund-ai`

**Canonical production:** Vercel project `osborn-model`, `https://osbornmodel.com`
**Source inputs:** Issue #2, merged PRs #3 and #4, repository code/docs/osstack configuration, and the owner decisions recorded in the request for this spec

## 1. Decision Summary

The first production increment will add **model versioning plus reproducible run history** to the five registry-based underwriting models. Every successful calculation will bind an immutable model version to canonicalized inputs, outputs, effective configuration, data snapshots, and provenance. An authenticated user will be able to inspect a private run and replay it against the same immutable version.

**Owner correction, 2026-07-12:** production authentication is not currently usable for the three real users. Registration is not exposed, and the existing password path cannot be treated as working. Authentication recovery, approval-gated open registration, bootstrap roles, and Model/App/Skill-category administration are a blocking Production Readiness Increment before model versioning can reach real users. This corrects any earlier wording that framed the immediate problem as entitlement-only.

This increment is additive. It does not change formulas, promote the Mac mini to a durable production architecture, deploy production, start OsbornPA, or rename the repository. The repository rename is planned only after this increment reaches production and its retro is accepted.

The production promise is:

> Given an authorized saved run whose immutable model artifact and snapshots are retained, OsbornModel can replay the run without fetching mutable external data and prove whether the canonical output is identical to the saved output.

## 2. Problem and Users

### 2.1 Problem

OsbornModel currently computes deterministic financial results but does not identify a model version in its model contract or compute response. The five registry routes do not persist runs.

Existing `memory_items` can label a record `model_run`, but its write path is best-effort, errors are swallowed, and its content does not preserve inputs, outputs, configuration, data, or provenance. A later formula, default, or runtime change can therefore silently invalidate history, and users cannot prove which logic produced a result.

### 2.2 Target users

- **Underwriter / analyst:** needs to revisit assumptions and results used for a decision.
- **Investment reviewer / approver:** needs evidence that a result came from a known model release and has not changed silently.
- **Model owner:** needs to publish a version intentionally, understand version usage, and compare replay results before rollout.
- **Operator / incident responder:** needs to trace failures by `run_id`, version, deployment, and request without seeing sensitive payloads in logs.
- **Auditor:** needs a tamper-evident manifest of inputs, outputs, configuration, snapshots, and source lineage.

## 3. Current Verified Facts

### 3.1 Product capability and journey

- `portal-v2` is the primary product: Next.js 16 App Router, React 19, TypeScript strict, and server-side financial engines.
- The registry contains five models: `msm`, `income-hold`, `logistics-dev-core`, `dc-idc`, and `blth-dcf`.
- Authenticated, entitled users load model metadata, enter assumptions, POST to `/api/models/{modelId}/compute`, and receive outputs, cash flow, sensitivities, waterfall data, and warnings.
- Four registry models have golden tests. `income-hold` has no golden test. The separate DC platform engine is not one of the five registry models and also lacks a golden test.
- The generic registry compute route does not write run history. A separate DCF proxy writes a minimal `model_run` memory item after success, but this is not a reproducible record.

### 3.2 Architecture and deployment

- The canonical web production is Vercel project `osborn-model` at `osbornmodel.com`, corrected by merged PR #3 and the remaining approval-boundary reference corrected by PR #4.
- Supabase provides authentication and the PostgreSQL data plane used by the web app.
- The research backend runs under launchd on a Mac mini and is exposed through an ephemeral cloudflared quick tunnel synchronized into Vercel configuration.
- **The Mac mini plus quick tunnel is transitional only. It is not the final durable production architecture and must never be presented as such.** This increment may observe and isolate that dependency but may not normalize it as the target architecture.
- The versioned run path for the five deterministic registry models must not depend on the research backend or the quick tunnel.

### 3.3 Existing data and authorization

- Supabase migrations define `profiles`, `entitlements`, `usage`, and `memory_items`, with RLS enabled.
- The code contains Supabase email/password and Google OAuth login paths, but the owner reports that none of the three real users can currently log in. The production authentication journey is therefore **unverified/broken**, regardless of route existence.
- The login page exposes no registration action. Local Supabase configuration permits email signup, but that does not prove production signup is enabled or usable.
- Server routes use `requireUser` or `assertEntitled`; middleware only performs a coarse session-presence gate.
- The persisted role schema supports only `user|admin`; tiers support only `free|pro|admin`. It does not represent the owner-required hierarchy of one bootstrap root administrator plus two lower `owner` users.
- The existing `/admin` page lets an `admin` change a user's tier. It cannot grant per-model-category permissions, accept natural-language administration, preview a change plan, or provide a complete administrative audit trail.
- `memory_items` is user-private under RLS and supports `model_run`, `report`, and `search`, but stores generic JSON content and an optional source reference.
- Free-tier seed access is `dcf`, while pro/admin model access is wildcard. This differs from the five registry IDs and must be reconciled explicitly before rollout rather than assumed.
- No committed secrets were found; examples use environment placeholders.

### 3.4 Owner authentication and administration decisions (2026-07-12)

- OsbornModel is in internal beta. Registration is open, but only three users are currently approved to use the product; expanding the approved cohort is a separate Admin decision.
- New registrations default to account `status=pending` with no Model, App, or Skill grants. Registration never implies activation or product access.
- The product owner's existing registered identity is the single bootstrap `admin` (displayed as **Admin / Root**). Bootstrap is by immutable Supabase user ID configured through an owner-approved migration/secret process, never by matching a display name or trusting a request field.
- The other two approved real users receive the lower `owner` role. In this product vocabulary, `owner` is an ordinary internal-beta user below `admin`; it is not equivalent to repository/product owner authority.
- Admin approves or rejects registrations and configures each Owner's visible/usable Models, Apps, and Skills.
- Owner data is fully visible to Admin by explicit owner policy: registration/profile data, authentication/account status, permission state, usage events, model runs, inputs, outputs, history, and other product-private records. This access is still authenticated, purpose-labeled, and audited. Owners cannot see each other's data.
- A management surface must support natural-language administration of model-category access. CLI is the recommended first surface because commands, diffs, confirmations, and audit evidence are easier to constrain; a website may follow using the same server-side policy service.
- Natural language is an intent input, never the authorization mechanism. Every mutation is parsed into an allowlisted structured policy change, validated, previewed as a diff, explicitly confirmed by `admin`, applied transactionally, and recorded in an append-only audit log.

### 3.5 Testing, CI, and observability

- The documented CI-equivalent gate is `cd portal-v2 && npm run build && npm test`. At the audited baseline, the test suite declares 165 tests.
- `npm run lint` is not a valid gate because no ESLint flat configuration is present.
- GitHub reports no Actions workflows or runs on `main`; there are no GitHub deployment records.
- Current operational signals are limited to platform/process logs, a research-backend `/health` endpoint, and local supervision. There is no structured `run_id` tracing, version adoption metric, persistence SLO, replay metric, or alert.
- The research backend persists jobs in SQLite but queues them in memory. Restart marks queued/running jobs failed. It has no cancellation or idempotency contract. These facts are adjacent risks, not scope for this increment.

### 3.6 GitHub and osstack state

- Issue #2 is the only open non-PR issue and is the audit handoff for this spec.
- Merged PRs are #1 (osstack onboarding), #3 (deployment truth), #4 (Vercel approval-boundary correction), #5 (this Product Upgrade Spec plus CTO amendments), #6 (versioning architecture), and #7 (Increment 0-1 Execution Contracts). None authorizes access implementation from this docs-only amendment.
- `.osstack/repo.yaml` names OsbornModel, `main`, the build/test gate, Vercel previews, and Vercel production.
- `.osstack/policy.yaml` is `mode: propose`, `auto_apply: false`; database migrations, CI, product scope, dependencies, and production deploy require approval. Secrets, destructive Git, and unreviewed external actions are forbidden.

## 4. Goals, Outcomes, and Non-goals

### 4.1 Goals

1. Restore verified signup/login/session recovery for the three real users before exposing model-run features.
2. Establish one `admin` (Admin / Root), two approved lower `owner` users, and approval-gated open registration.
3. Provide safe, auditable natural-language administration of model-category permissions.
4. Assign every available registry model an immutable, human-readable semantic version and content digest.
5. Persist every successful entitled registry computation exactly once as a private, inspectable run.
6. Preserve the complete effective execution envelope needed for offline replay.
7. Let the user list, inspect, and replay their own runs without exposing formulas or another user's data.
8. Detect and report output drift rather than silently replacing historical truth.
9. Introduce measurable rollout, rollback, and production verification gates.

### 4.2 Product outcomes

- All three approved real users can complete production login; exactly one resolves to `admin` and exactly two resolve to the lower `owner` role.
- 100% of new public registrations begin pending with zero Model/App/Skill category or resource access.
- 100% of administrative mutations have a confirmed structured plan and immutable audit event; natural-language parsing produces zero direct writes.
- Admin can retrieve complete Owner registration, permission, usage, and private run data; every administrative read is audited. Owner-to-Owner data access remains zero.
- At least 99.9% of successful compute responses in the enabled cohort have a durable run record within the request transaction boundary.
- At least 99% of eligible deterministic replay attempts complete, excluding explicitly classified unavailable-artifact cases.
- 100% of saved runs expose version, timestamps, status, hashes, and provenance completeness.
- Zero cross-user run reads in automated RLS/API tests and production authorization probes.

### 4.3 Non-goals

- Changing financial formulas, defaults, field meanings, or golden expected values.
- Versioning research reports, pitch generation, search, generic DCF proxy jobs, or the separate DC platform engine in this first increment.
- Making the research backend, Mac mini, quick tunnel, or SQLite durable production infrastructure.
- Adding job cancellation, job retry, queue recovery, or research-job idempotency.
- Creating a general event-sourcing platform, public sharing, collaboration, exports, deletion UX, or legal-record retention policy.
- Restoring EdgeOne or treating old EdgeOne instructions as current.
- Starting OsbornPA, invoking unattended business implementation, or deploying production.
- Renaming `re-fund-ai`; rename planning begins only after the production increment and retro.

## 5. Core User Journeys

### 5.0 Register, recover access, and administer model access

1. A new user registers with email/password or an owner-approved OAuth provider and completes required verification.
2. The account is created as `pending`, can reach only account-status/logout/recovery surfaces, and has no Model/App/Skill category or resource grants.
3. The bootstrap `admin` logs in with a verified identity and sees the three known accounts plus pending registrations.
4. Admin approves the two verified existing users as `owner` and grants explicit Model, App, and Skill categories/resources. Rejection leaves the account unable to use the product.
5. For natural-language administration, Admin enters a command such as “allow Alice to use underwriting models except BLTH DCF.” The system returns a structured interpretation, affected identities/resources, before/after diff, risk warnings, and an idempotency key.
6. Nothing changes until Admin explicitly confirms the exact plan. The system applies it transactionally and returns an audit event ID.
7. Ambiguous user identity, unknown category, privilege escalation, bulk change, self-demotion, or root-account mutation is rejected or requires a separately defined break-glass flow.
8. Admin may inspect an Owner's registration data, permission state, usage records, and private run detail. The system records actor, target user, purpose, record classes, time, and correlation ID for every such read.

Password reset, email confirmation, expired-link handling, duplicate signup, OAuth callback failure, and disabled-account messaging are part of this journey; “permission denied” must not be shown when authentication itself failed.

### 5.1 Run and save

1. An authenticated user opens an entitled registry model.
2. The UI shows the active model version next to the model name.
3. The user submits assumptions with a client-generated idempotency key.
4. The server resolves the active immutable version, validates and canonicalizes effective inputs (including defaults), captures effective configuration and data snapshots, computes once, and persists the run atomically.
5. The response contains `runId`, `modelId`, `modelVersion`, `createdAt`, `result`, and `provenanceStatus`.
6. The UI shows success only when the durable run exists. A persistence failure returns a retriable failure and never claims that history was saved.

### 5.2 Browse and inspect history

1. The user opens My Work / Run History.
2. The list shows model, version, created time, run status, a compact result summary, and replay state.
3. Filters support model and date; pagination is stable by `(created_at, id)`.
4. Selecting a run shows submitted inputs, effective inputs/defaults, outputs, configuration, snapshot provenance, hashes, deployment reference, and warnings.
5. Formula source and secrets are never returned.

### 5.3 Replay

1. The owner of a completed run selects Replay.
2. The server authorizes access, loads the exact immutable model version and stored snapshots, and creates a new run with `replay_of_run_id`.
3. No network fetch is permitted during replay.
4. The service compares canonical output hashes and returns `identical`, `drifted`, or `unavailable`, with field-level differences for drift.
5. The original run is never modified.

### 5.4 Model release

1. A model owner proposes a new version in code with a changelog and golden evidence.
2. CI verifies immutable version uniqueness, content digest, schema compatibility, golden cases, and replay fixtures.
3. A preview deployment runs shadow/replay validation but does not activate the version in production.
4. The owner explicitly approves activation. Activation is auditable and rollback selects the prior version for new runs without deleting either version.

## 6. Functional Requirements

### 6.0 Authentication, roles, and natural-language administration

- **FR-A1:** Production MUST expose a tested registration journey and password recovery. Login errors distinguish invalid credentials, unverified account, disabled account, expired recovery, and service failure without leaking account existence to anonymous attackers.
- **FR-A2:** New registrations default atomically to `status=pending`, no effective product role, and zero Model/App/Skill category or resource grants. Only Admin approval may transition them to `active` and assign `owner`.
- **FR-A3:** Exactly one immutable bootstrap identity is `admin` at launch and is displayed as Admin / Root. Neither signup metadata nor natural language can create, transfer, delete, or demote it.
- **FR-A4:** The two other approved real users are assigned `owner`, which is lower than `admin`. Owner may use only explicitly granted resources and cannot manage identities, roles, grants, production, secrets, or the Admin account unless a later owner-approved capability matrix says otherwise.
- **FR-A5:** Permissions are grants over stable `resource_kind` and `resource_id`, including `model_category`, `model`, `app_category`, `app`, `skill_category`, and `skill`. Deny precedence, inheritance, wildcard semantics, and category membership are deterministic and testable.
- **FR-A6:** A model belongs to one or more versioned categories. Category changes do not silently rewrite historical authorization evidence.
- **FR-A7:** The natural-language management surface is accessible only to `admin`, uses the same authorization service as deterministic UI/CLI commands, and permits only an allowlisted intent grammar.
- **FR-A8:** Every natural-language request follows `parse -> resolve identities/resources -> validate -> preview diff -> explicit confirm -> transactional apply -> audit`. Parsing never performs writes.
- **FR-A9:** Confirmation binds actor, normalized plan hash, current policy revision, expiry, and idempotency key. Stale plans fail with `409 POLICY_REVISION_CHANGED`.
- **FR-A10:** Bulk grants, wildcard grants, Admin-account changes, deletion, and self-affecting changes are high risk. Initial release permits natural-language approval/rejection and explicit per-user Model/App/Skill category/resource grants and revocations; it forbids Admin transfer/demotion and destructive user deletion.
- **FR-A11:** CLI is the first recommended delivery surface; a website may use the same typed policy API later. Surface choice does not change authorization, confirmation, audit, or acceptance requirements.
- **FR-A12:** Every signup, login/recovery outcome, role/grant change, failed admin attempt, preview, confirmation, and rollback produces a safe audit/security event without passwords, tokens, or raw prompts containing unnecessary personal data.
- **FR-A13:** Admin can list and inspect all approved/pending accounts and read each Owner's complete product data, including private model inputs/outputs and usage history. Every administrative read requires a purpose code and creates an audit event. Owner can read only their own data.
- **FR-A14:** Authorization is policy-driven rather than hard-coded to three users. Environment policy `access_stage=internal_beta` enables open registration plus Admin approval; future stages may change approval, privacy visibility, roles, and grant defaults through versioned policy/migrations without changing model/run ownership keys.

### 6.1 Version registry

- **FR-V1:** Each registry entry MUST expose `modelId`, SemVer `version`, `inputSchemaVersion`, `outputSchemaVersion`, `engineArtifactDigest`, `releasedAt`, and `status` (`draft`, `active`, `retired`, `blocked`).
- **FR-V2:** `(modelId, version)` and `engineArtifactDigest` MUST be immutable after release. A code or default change requires a new version.
- **FR-V3:** Exactly one version per model may be active for new runs in a given production environment.
- **FR-V4:** Retired versions remain replayable while retention permits; `blocked` versions remain inspectable but cannot execute.
- **FR-V5:** Model metadata APIs and compute responses MUST include the resolved version.
- **FR-V6:** Formula source remains server-only; artifact digests prove identity without exposing source.

### 6.2 Run creation

- **FR-R1:** The compute contract accepts `inputs`, optional `dataSnapshots`, and required `idempotencyKey` scoped to user and model.
- **FR-R2:** The server, not the client, resolves the active version and all effective defaults.
- **FR-R3:** Validation failures create no completed run. They MAY create a minimal security/operational event with no sensitive values.
- **FR-R4:** A successful HTTP response requires a committed run plus all required immutable child records.
- **FR-R5:** Repeating an idempotency key with the same canonical request returns the existing run. Reuse with different content returns `409 IDEMPOTENCY_CONFLICT`.
- **FR-R6:** Status transitions are append-only and constrained: `pending -> running -> succeeded|failed`; replay additionally records comparison status.
- **FR-R7:** Failed runs store typed error code, safe message, stage, version, and hashes of accepted inputs when available; stack traces remain in restricted logs.

### 6.3 History and replay

- **FR-H1:** Owner users can list and read only their own runs. The sole Admin may read all Owner runs under the explicit internal-beta privacy policy, and every administrative read is purpose-labeled and audited.
- **FR-H2:** History defaults to newest first and uses cursor pagination; it never depends on `memory_items` search success.
- **FR-H3:** Run details include provenance completeness: `complete`, `partial`, or `not_applicable`, with missing components named.
- **FR-H4:** Replay always creates a distinct run linked to the original and uses the original immutable execution envelope.
- **FR-H5:** Drift details identify JSON Pointer paths and saved/replayed hashes. Numeric display tolerances do not convert a non-identical canonical hash into `identical`.
- **FR-H6:** If an artifact is blocked or unavailable, replay returns an explicit, non-retriable reason; it never falls forward to the active version.

### 6.4 Memory integration

- **FR-M1:** `model_runs` is the source of truth for run history. `memory_items` remains a derived discovery index only.
- **FR-M2:** A successful run MAY enqueue/upsert a `memory_items` projection keyed by `run_id`. Projection failure is observable and repairable but does not corrupt the run.
- **FR-M3:** Existing memory entries remain readable and are labeled `legacy / not reproducible`; they are never upgraded by inventing missing provenance.

## 7. Failure Scenarios and Required Behavior

| Scenario | Required behavior | User-facing result | Evidence/metric |
|---|---|---|---|
| Invalid or non-JSON body | Reject before execution | `400 INVALID_REQUEST` | request outcome count |
| Input schema failure | No completed run | `422 INPUT_INVALID` with safe field errors | validation failure by version |
| Unauthenticated / not entitled | No run payload created | `401` / `403` | access-denied count, no input values |
| Signup succeeds but profile bootstrap fails | Roll back or quarantine identity with no grants | account pending; operator-visible repair state | signup/profile invariant |
| Login provider/session exchange fails | Do not describe as model permission failure | typed authentication recovery message | auth outcome by stage/provider |
| Natural language is ambiguous or names multiple users | No mutation; require clarification | preview rejected with candidates, no sensitive data | parse rejection audit |
| Prompt attempts privilege escalation/root mutation | Reject before preview | `403 ADMIN_INTENT_FORBIDDEN` | high-severity security event |
| Policy changed after preview | Reject stale confirmation | `409 POLICY_REVISION_CHANGED` | concurrency test/audit |
| Policy transaction partially fails | Roll back all grant/role changes | safe retriable failure + audit ID | transaction invariant |
| Unknown/retired/blocked version request | Never substitute another version | `404`, `409`, or `423` typed error | version resolution event |
| Duplicate idempotency key, same body | Return original run | `200`/`201` with same `runId` | dedupe count |
| Duplicate key, different body | Reject | `409 IDEMPOTENCY_CONFLICT` | conflict alert threshold |
| Compute exception | Mark run failed atomically with safe error | `500 COMPUTE_FAILED`, correlation ID | failed runs by version/stage |
| Database unavailable before compute | Do not compute | `503 RUN_STORE_UNAVAILABLE`, retriable | persistence availability |
| Commit fails after compute | Do not return result; retry with same key is safe | `503 RUN_COMMIT_FAILED` | orphan/commit failure count |
| Memory projection fails | Run remains valid; schedule repair | success plus projection pending | projection lag/dead letters |
| Snapshot incomplete for data-dependent execution *(future data-dependent models; unreachable in the first increment — Amendment A2)* | Do not claim reproducibility | reject, or save as `partial` only if owner-approved policy permits | provenance completeness |
| Replay tries network access | Abort replay | `500 REPLAY_NETWORK_FORBIDDEN` | invariant violation alert |
| Artifact missing | Preserve original; do not use active version | `409 ARTIFACT_UNAVAILABLE` | replay unavailable count |
| Canonical output differs | Preserve both runs and diff | `drifted`, never silently overwrite | replay drift alert |
| User deleted/disabled | Apply approved retention policy; deny access | `401/404` | privacy audit event |

## 8. Data Model

The implementation may use equivalent PostgreSQL names, but must preserve these contracts. All timestamps are UTC `timestamptz`; identifiers are UUIDv7 or UUID with sortable creation cursor. JSON uses RFC 8785 JSON Canonicalization Scheme (JCS) before SHA-256 hashing. Non-finite numbers are rejected; dates, currency, percentages, and decimal rounding rules are schema-defined.

### 8.0 Identity and access policy records

- `profiles` adds a lifecycle status (`pending|active|rejected|disabled`) and a nullable role constrained to `admin|owner`. Pending/rejected accounts have no effective role or grants. The migration maps existing records explicitly and fails if the three approved immutable IDs cannot be reconciled.
- `model_categories` stores stable category IDs, names, status, and policy revision. `model_category_memberships` links stable model IDs to categories with effective timestamps; it does not rewrite historical policy evidence.
- `access_grants` stores subject user ID, resource kind/ID, effect, grant origin, policy revision, effective/expiry timestamps, granting actor, and audit event ID. Initial release prefers explicit grants and forbids natural-language wildcards.
- `policy_change_plans` stores normalized allowlisted operations, plan hash, actor, base policy revision, status, expiry, idempotency key, and confirmation metadata. Raw natural-language prompts are excluded or separately redacted under an approved retention policy.
- `admin_audit_events` is append-only and records signup/profile invariants, login/recovery security outcomes, previews, confirmations, grant mutations, rejections, and rollback references using safe metadata.
- `access_stage_policies` versions the internal-beta settings: signup open, Admin approval required, default grants none, Admin-to-Owner data visibility full/audited, Owner-to-Owner visibility denied. This is the extension point for later public-beta/open-stage policies.
- Database constraints enforce one bootstrap `admin` for the initial release. A later Admin transfer requires a separate owner-approved break-glass design and migration.

### 8.1 `model_versions`

| Field | Contract |
|---|---|
| `id` | immutable UUID primary key |
| `model_id` | stable registry identifier |
| `version` | SemVer; unique with `model_id` |
| `status` | `draft|active|retired|blocked` |
| `input_schema_version` / `output_schema_version` | explicit compatibility identifiers |
| `definition_manifest` | metadata, field/default manifest, compatibility notes; no executable source |
| `definition_hash` | SHA-256 JCS hash of definition manifest |
| `engine_artifact_digest` | immutable server artifact/content digest |
| `source_commit_sha` | 40-character Git commit that built the artifact |
| `released_at`, `released_by` | activation audit fields |
| `supersedes_id` | nullable prior version |
| `changelog` | user/reviewer-readable reason and compatibility statement |

Database constraints prevent mutation of released identity/hash fields and prevent multiple active versions per `model_id` and environment.

**Artifact retention strategy (Amendment A1).** Released model versions are retained as versioned source modules inside the repository: `portal-v2/lib/engine/models/<modelId>/<version>/` (definition, defaults, compute). The registry maps `(modelId, version)` to the module; `engine_artifact_digest` is the SHA-256 over the version directory's canonicalized source files, and `source_commit_sha` records the releasing commit.

Every deployment ships all released versions. Five small pure-TypeScript models make the bundle cost negligible and git history is the immutable store, so replay executes the original module with no external artifact infrastructure. CI recomputes digests to prove immutability (AC-02). An external compiled-artifact store was considered and rejected as disproportionate for this product's size; revisit only if model count or artifact size makes in-repo retention impractical.

### 8.2 `model_runs`

| Field | Contract |
|---|---|
| `id` | public opaque run ID |
| `user_id` | owner; RLS isolation key |
| `model_version_id` | immutable foreign key |
| `status` | `pending|running|succeeded|failed` |
| `idempotency_key` | unique per `(user_id, model_id)` |
| `request_hash` | canonical requested-input envelope hash |
| `input_hash`, `output_hash`, `config_hash`, `snapshot_set_hash`, `provenance_hash` | tamper-evident component hashes |
| `execution_manifest_hash` | hash binding all component hashes, version, and runtime identity |
| `replay_of_run_id` | nullable self-reference |
| `replay_result` | `not_requested|identical|drifted|unavailable` |
| `provenance_status` | `complete|partial|not_applicable` |
| `runtime_manifest` | runtime family/version, build/deployment ID, region; no secrets |
| `error_code`, `error_stage`, `safe_error_message` | nullable typed failure fields |
| `created_at`, `started_at`, `completed_at` | lifecycle timestamps |

### 8.3 `model_run_inputs`

- One row per run with `submitted_input`, `effective_input`, `defaults_applied`, schema version, and canonical hash.
- `submitted_input` preserves user intent; `effective_input` is the only input passed to compute.
- Secrets, session identifiers, and unrelated request metadata are prohibited.

### 8.4 `model_run_outputs`

- One row per successful run with the complete result envelope, output schema version, canonical hash, and a separately derived non-authoritative display summary.
- Outputs are immutable. Corrections create a new model version and run.

### 8.5 `model_run_configs`

- Stores only calculation-affecting effective configuration: rounding policy, locale-independent units, feature flags that affect results, and dependency/provider identifiers where applicable.
- Secret values are never stored. A secret that affects deterministic output must be represented by a non-secret version identifier or digest approved for disclosure.

### 8.6 Data snapshots — contract binding now, tables deferred (Amendment A2)

The five registry models are deterministic and local-data-only, so a first-increment run records an empty snapshot set: `snapshot_set_hash` is the fixed canonical hash of the empty set and `provenance_status=not_applicable`.

The `data_snapshots` / `model_run_snapshots` tables — together with their ingestion size/schema/content-type/URL rules and license/retention classification — are **deferred to the first data-dependent-model increment**; building them now would be speculative. The following contracts bind that future work:

- A snapshot contains immutable canonical payload, schema, `observed_at`, `effective_at/as_of`, source reference, source content hash, ingestion method, and license/retention classification.
- Identical snapshots may be content-addressed and deduplicated; run links preserve ordered role/purpose.
- Future data-dependent models must persist the exact values consumed. A URL alone is insufficient.

### 8.7 Provenance records — contract binding now, table deferred (Amendment A2)

For first-increment runs, provenance is fully expressed by run-level fields: `provenance_status` (`not_applicable` for the deterministic local-data models), `model_run_inputs.defaults_applied` (accounting for `user_input` vs `default`), and the component hashes. The dedicated `provenance_records` table is **deferred to the first data-dependent-model increment** alongside 8.6. When built, each run binds zero or more immutable records containing:

- `kind`: `user_input`, `default`, `uploaded_file`, `external_source`, `derived`, or `system_config`;
- source identity and URI where permitted;
- observed/effective timestamps;
- parent component hashes and transformation identifier;
- citation/field paths showing which effective inputs were affected;
- capture actor and method;
- classification, retention, and redaction state.

### 8.8 `run_events` and audit trail

- Append-only lifecycle and administrative events: created, execution started, succeeded/failed, replayed, version activated/retired/blocked, payload exported/deleted under policy.
- Events include actor type/ID, run/version ID, timestamp, correlation ID, and safe metadata. Previous-event hash-chaining is deferred until an external audit consumer exists (Amendment A2); until then events are plain append-only rows protected by database grants.
- Operational logs reference IDs and hashes, never raw financial inputs or outputs by default.

## 9. Reproducibility Contract

A run is **reproducible** only when all conditions below are true:

1. The exact `model_id@version` and `engine_artifact_digest` are available and allowed to execute.
2. Submitted and effective inputs pass their recorded schemas and match stored hashes.
3. All calculation-affecting defaults and configuration are captured and match stored hashes.
4. Every external or uploaded datum consumed is available as an immutable snapshot; replay performs zero network fetches.
5. The supported runtime manifest can execute the artifact in an isolated replay path.
6. Replay produces an RFC 8785-canonical output whose SHA-256 equals the saved `output_hash`.
7. The execution manifest recomputes to the stored manifest hash.

`identical` means exact canonical equality, not visual similarity or tolerance-based equality. Display-level numeric tolerances may be reported separately for diagnosis but cannot satisfy the reproducibility promise. `drifted` means replay executed but hashes differed. `unavailable` means a required artifact, snapshot, schema adapter, or approved runtime is absent/blocked. `partial` provenance means the run is historical evidence but is not reproducible.

Retention must cover the model artifact, schemas/adapters, input/output/config payloads, and data snapshots for the same approved period. A retention deletion must atomically make replay status `unavailable` with a reason; it must not leave a false reproducibility claim.

## 10. Permissions, Privacy, and Security

- Supabase Auth remains the identity provider. Browser-supplied `user_id`, model version status, hashes, timestamps, and provenance identity are untrusted.
- The authorization hierarchy for this increment is singleton `admin` (Admin / Root) above `owner`; `pending|rejected|disabled` are account lifecycle states, not roles.
- Public signup creates identity, not authorization. Email verification, rate limiting, bot/abuse protection, recovery, disabled-user handling, pending-account isolation, and explicit Admin approval are mandatory before an account receives product access.
- Natural-language prompts are untrusted input. They cannot invoke shell commands, SQL, arbitrary tools, service-role clients, secrets, production deploys, or non-allowlisted policy operations.
- The service-role key remains server-only. Natural-language parsing and preview run without service-role mutation authority; only the confirmed transactional apply step may call the narrow policy service.
- Server authorization requires an active authenticated user and a current Model/App/Skill grant. Owners read/replay their own runs; Admin may inspect all Owner product data under the explicit internal-beta privacy policy.
- RLS is mandatory on every run payload/link table. Policies use `auth.uid() = user_id`; service-role access is restricted to server-only maintenance and is audited.
- Admin's full Owner-data visibility is an intentional product requirement, not break-glass access. It is enforced only through Admin-authorized server paths and every read is purpose-labeled and audited. Direct browser use of a service-role key remains prohibited.
- Run IDs are opaque and not authorization tokens. List/detail endpoints use bounded pagination and rate limits.
- Raw inputs/outputs/snapshots are classified confidential. They are encrypted in transit and at rest by managed services; logs, analytics, error trackers, and PR evidence contain only IDs, hashes, synthetic fixtures, or explicitly redacted samples.
- API responses use `Cache-Control: private, no-store`. Public/CDN caching of run payloads is prohibited.
- Idempotency keys are high-entropy, scoped, expiry-governed identifiers and are never reused across users.
- Snapshot ingestion enforces size, schema, content type, URL scheme, and source allow/deny rules. Replay denies all outbound network access.
- Formula black-box behavior remains: model source is not shipped to clients or stored in user-visible manifests.
- Deletion/export/retention behavior requires a separate owner-approved policy before general availability. Until then, rollout is limited to internal/approved users with a documented retention default.
- Database migrations, secrets/config changes, CI changes, and production deploy remain explicit owner approval gates under osstack policy.

## 11. API and Compatibility Contract

Proposed additive contracts (exact paths may be adjusted during implementation review):

- `POST /api/auth/register`, verification callback, and recovery endpoints provide the tested public identity journey; successful registration remains pending/no-access.
- `GET /api/admin/access/users`, Owner data/usage inspection endpoints, and deterministic typed policy endpoints are `admin` only.
- `POST /api/admin/access/interpret` returns a no-write structured plan and policy diff.
- `POST /api/admin/access/plans/{planId}/confirm` applies an unchanged, unexpired plan transactionally.
- CLI and website clients call these same typed endpoints; neither receives the Supabase service-role key.
- `GET /api/models` and `GET /api/models/{modelId}` add `activeVersion` and schema identifiers.
- `POST /api/models/{modelId}/runs` creates and computes a durable run.
- `GET /api/runs?modelId=&cursor=&from=&to=` lists the caller's runs.
- `GET /api/runs/{runId}` returns the authorized immutable detail.
- `POST /api/runs/{runId}/replay` creates a replay run.
- Existing `POST /api/models/{modelId}/compute` remains during migration, then becomes an adapter to the run service and returns its existing `result` plus additive run metadata.

All error responses use stable codes plus a correlation ID. Payload schemas are versioned. Additive response fields preserve existing clients. Removing the legacy route or changing numeric semantics requires a later deprecation plan and owner approval.

## 12. Migration and Backward Compatibility

### 12.1 Database migration

1. Inventory the three production identities by immutable Supabase user ID and back up/redact current profile, auth-provider, and grant state.
2. Add lifecycle/role/category/grant/stage-policy/plan/audit structures, migrate exactly one approved ID to `admin` and two approved IDs to active `owner`, and leave every other/new identity pending with zero grants.
3. Add run tables, constraints, indexes, RLS policies, and grants without destructive history rewrites.
4. Seed one baseline version for each of the five registry models, with digests generated from the exact reviewed artifact and baseline commit.
5. Verify RLS and Admin server-mediated visibility with Admin, each Owner, pending user, anonymous, and maintenance-role cases before any traffic enablement.
6. Do not rewrite `memory_items`. Add nullable projection linkage only if required and safe.
7. Every migration has a forward-only recovery script or compensating migration tested on a production-like clone. No destructive down migration runs in production.

### 12.2 Legacy history

- Existing `memory_items.kind=model_run` records remain visible as legacy entries.
- They display `version unknown`, `provenance unavailable`, and `replay unavailable`.
- No inference from current code, timestamps, or titles may manufacture a version or output hash.
- Duplicate legacy/current cards may be reconciled only by a deterministic source reference, never title matching.

### 12.3 Compute compatibility

- Phase 1 keeps old response shape and adds optional run metadata.
- The same validation/defaulting function must serve legacy adapter and new run endpoint to avoid divergent effective inputs.
- New active versions cannot change old replay behavior. Schema adapters are version-to-version, explicit, tested, and never used to replay against a different engine version.

## 13. Increment Plan and Dependencies

### Production Readiness Increment: authentication recovery and access administration (blocking)

- Reproduce and classify login failures for all three real users using synthetic/redacted evidence; verify production Supabase URL, redirect URLs, email provider, OAuth provider, cookies, and profile trigger state.
- Add approval-gated open registration, email verification/recovery, pending-by-default accounts, and the one-Admin/two-Owner bootstrap migration.
- Replace tier-only administration with a typed Model/App/Skill category/resource grant service, Admin Owner-data inspection, and complete mutation/read audit log.
- Deliver the constrained CLI natural-language admin workflow first, or document an owner-approved website-first exception using the same API.
- Verify all three known users can authenticate and receive exactly their approved access before model versioning rollout.
- Dependencies: owner supplies the three immutable Supabase user IDs through a secure channel, approves the role/capability matrix and category taxonomy, and separately approves migrations/runtime/production deployment.
- This readiness increment may be implemented in separate PRs. It does not authorize implementation from this docs-only PR.

### Increment 0: Approval and baseline evidence (docs/fixtures only)

- Owner approves scope, reproducibility definition, retention default, access boundary, and rollout cohort.
- Claude CTO review signs off architecture risks and implementation decomposition.
- Capture baseline build/test output, five model manifests, four existing golden fixtures, and the documented `income-hold` coverage gap.
- Dependency: this spec merged. No production change.

### Increment 1: Version contract and release evidence

- Add version metadata/digests and immutable release manifest for five registry models.
- Add uniqueness/content-change/golden contract tests. Add `income-hold` golden coverage before activating its version.
- Add version to metadata and existing compute responses.
- Dependency: model owner approves baseline version mapping and any documented golden deviation.

### Increment 2: Durable run write path

- Apply additive Supabase schema/RLS after approved migration rehearsal.
- Implement canonicalization, hashing, idempotency, atomic persistence, typed errors, and structured safe telemetry.
- Keep history UI disabled; shadow or internal-only write rollout first.
- Dependency: production-like migration rehearsal, security review, and the structured telemetry counters of Section 14.3 (Amendment A3).

### Increment 3: Private history and replay

- Add list/detail UI and API, legacy labeling, replay isolation, diffing, and derived memory projection.
- Verify replay network denial and cross-user isolation.
- Dependency: retained artifacts/snapshots and supported runtime manifest.

### Increment 4: Production rollout and stabilization

- Preview verification, owner approval, internal-allowlist shadow phase, rollback rehearsal, general availability decision (Amendment A4).
- Run the production verification matrix and preserve evidence in GitHub.
- Dependency: all gates in Sections 15-17.

### Explicitly later

- Durable research-backend hosting and named networking.
- Research/pitch/search/DC platform versioned execution.
- Queue idempotency/cancel/recovery.
- Repository rename plan after retro.

## 14. Rollout, Rollback, Monitoring, and Deployment Verification

### 14.1 Rollout (right-sized — Amendment A4)

1. **Preview:** synthetic data only; schema, RLS, API compatibility, replay, and browser journey.
2. **Internal allowlist (shadow):** persist runs for owner-approved internal accounts; history hidden or internal-only. Compare the legacy compute result with the persisted result for 100% of runs.
3. **GA:** owner decision, only after production gate approval (Section 17) and zero unresolved severity-1/2 findings.

Percentage-based canary and ramp stages are intentionally omitted: at the current user count they cannot form statistically meaningful cohorts. Reinstate staged percentage ramps when the user base makes them observable.

Feature controls separate `version_metadata`, `run_persistence`, `history_read`, and `replay`. Flags that affect calculation are captured in run configuration; rollout targeting metadata is not exposed to clients beyond necessary state.

### 14.2 Rollback

- First response: disable replay/history UI or run persistence flag while keeping legacy compute available, provided doing so does not return an unsaved result under a UI promise of saved history.
- Version rollback changes the active pointer for **new** runs to the prior immutable version. Existing runs and artifacts remain unchanged.
- Application rollback must be compatible with additive schema. Do not drop tables/columns during incident response.
- If write correctness or tenant isolation is uncertain, stop the new run endpoint and preserve evidence. Privacy/security incidents take precedence over availability.
- Rollback is complete only when probes pass, active version is verified, error rate returns to baseline, and an incident record references affected run/version/deployment IDs.

### 14.3 Required monitoring (right-sized — Amendment A3)

Structured telemetry is mandatory from the first increment. Every run and replay emits run/version/correlation IDs, outcome, latency, and typed error codes; counters cover:

- Compute requests/success/failure and latency by model/version/deployment.
- Durable run commit success and latency; successful computes without run records (target zero).
- Idempotency dedupe/conflict counts.
- Provenance completeness.
- Replay attempts, identical/drifted/unavailable rates and latency.
- History read latency/error rate and authorization denials.
- Memory projection lag/failure.
- Database errors, RLS denials, storage growth, artifact availability, and migration version.
- Mac mini/tunnel health remains a separately labeled transitional research signal; it must not be included in the deterministic run-path SLO.

At the product's current traffic (single-digit daily active users), time-window SLO paging is noise. Real-time alerting infrastructure is NOT part of this increment and lands with the owner-approved transitional-architecture increment (Owner Decision 2: tunnel/backend monitoring), into which these run-path counters plug directly.

Until then the following ZERO-TOLERANCE invariants are enforced where they can actually fail: in CI, preview, and internal-shadow probes, plus a daily counters review surfaced through `osstack daily`:

- any successful compute response without a committed run (AC-05/AC-07);
- any cross-user run access (AC-10);
- any replay drift on an unchanged artifact/runtime (AC-13/AC-14);
- run-commit failures visibly above baseline in the daily counters review.

### 14.4 Deployment verification

- Verify the deployment is Vercel project `osborn-model` and canonical domain is `osbornmodel.com`.
- Record Vercel deployment ID/URL, source commit, Supabase migration version, active model versions, feature flag state, verifier identity, and UTC time.
- Probe anonymous redirect/API denial, entitled compute, unentitled denial, history ownership, replay, idempotent retry, and cross-user denial with synthetic accounts.
- Confirm the browser bundle contains no compute source or server secrets.
- Confirm replay has no outbound requests using an enforced network-deny test, not log observation alone.
- Production writes/deploys require owner approval and are outside this docs-only PR.

## 15. Automatically Verifiable Acceptance Criteria

Each criterion must produce machine-readable output attached or linked in the implementation PR. Placeholder test names describe behavior, not mandated tooling.

| ID | Acceptance criterion | Automated proof |
|---|---|---|
| AC-01 | All five registry models expose valid unique SemVer, schema versions, and immutable digest | registry contract test + manifest JSON |
| AC-A01 | Registration, verification, login, logout, password reset, expired link, and session refresh pass in preview and production probes | browser/API auth matrix with synthetic accounts |
| AC-A02 | The three approved real identities can log in; exactly one is `admin` (Admin / Root) and exactly two are lower `owner` users | redacted production verification signed by owner/evaluator |
| AC-A03 | A new public registration is `pending` with zero Model/App/Skill category or resource access | database/RLS/API integration test |
| AC-A04 | Owner cannot list users, inspect another Owner, change roles/grants, use Admin APIs, access Admin data, or exceed explicit Model/App/Skill grants | role/capability matrix tests |
| AC-A05 | Admin bootstrap cannot be created/transferred/demoted/deleted by signup, profile metadata, UI, CLI, natural language, or ordinary Admin API | negative security suite |
| AC-A06 | Each Model/App/Skill has stable category membership and effective grants resolve deterministically with documented precedence | policy property/fixture tests |
| AC-A07 | Natural-language parse and preview perform zero writes; ambiguous/forbidden intents are rejected | database snapshot + adversarial prompt suite |
| AC-A08 | Confirmed plan is bound to actor, plan hash, revision, expiry, and idempotency key; stale/double confirmation is safe | concurrency/idempotency integration tests |
| AC-A09 | Grant/revoke applies transactionally and creates an immutable audit event containing before/after policy without secrets | fault-injection + audit schema test |
| AC-A10 | Authentication failures never render entitlement/upgrade messaging, and pending users see a distinct status path | browser journey assertions |
| AC-A11 | Admin can read both Owners' complete registration, permission, usage, input/output, and run-history records through Admin-only APIs | Admin visibility integration tests |
| AC-A12 | Every Admin read of Owner-private data records actor, target, purpose, record classes, timestamp, and correlation ID; Owner-to-Owner reads remain denied | audit/RLS/API tests |
| AC-A13 | Switching a fixture from `internal_beta` to a future stage changes approval/privacy defaults through policy without rewriting identity or run ownership | policy migration/compatibility test |
| AC-02 | Changing compute/default/schema content without changing version fails CI | mutation/fixture test |
| AC-03 | All five models, including `income-hold`, pass approved golden cases | golden test report, 5/5 coverage |
| AC-04 | Compute response preserves existing `result` and adds run/version metadata | API contract snapshot |
| AC-05 | One successful request creates exactly one succeeded run with all required child records/hashes | transaction integration test |
| AC-06 | Same idempotency key/body returns same run; changed body returns 409 | concurrency/idempotency test |
| AC-07 | Database commit failure never returns a successful result | fault-injection test |
| AC-08 | JCS canonicalization yields stable hashes across key order and supported runtime | canonicalization vectors |
| AC-09 | Non-finite/ambiguous numeric and date inputs are rejected | schema/property tests |
| AC-10 | User A cannot list/read/replay user B run; anonymous denied; service access audited | Supabase RLS + route integration tests |
| AC-11 | Entitlement is enforced for new runs and replay policy matches approved decision | access matrix test |
| AC-12 | History pagination is stable with equal timestamps and no duplicates/skips | pagination integration test |
| AC-13 | Replay of every golden run performs zero network calls and has identical output/manifest hashes | isolated replay suite |
| AC-14 | Forced output mutation is reported `drifted` with path diff, not `identical` | replay negative test |
| AC-15 | Missing artifact/snapshot reports `unavailable` and never selects active version | replay availability test |
| AC-16 | Legacy memory run displays unknown version/non-reproducible and is not rewritten | migration/UI test |
| AC-17 | Run payload responses are private/no-store and exclude formula source/secrets | header/schema/bundle inspection |
| AC-18 | Migration applies twice safely where designed, RLS exists on every table, and rollback compensation is rehearsed | ephemeral database migration script |
| AC-19 | Structured telemetry contains run/version/correlation IDs but no fixture input/output secrets | log capture/redaction test |
| AC-20 | `npm run build && npm test` passes from `portal-v2`; implementation adds GitHub-required checks before merge *(adding CI is a `ci`-category change — rides an explicit owner approval inside its increment per `.osstack/policy.yaml`; Amendment A6)* | command transcript + GitHub check links |
| AC-21 | Desktop/mobile browser journey covers run, history, detail, replay, drift/unavailable states without console/network errors *(introducing Playwright is a new dev dependency — `dependencies` category, owner-approved inside its increment; Amendment A6)* | Playwright traces/screenshots |
| AC-22 | Preview and production probes verify domain/deployment/source/migration/version match | signed deployment verification JSON |

## 16. Evidence and Proof Requirements

Implementation and release evidence must be reviewable from GitHub and must not rely on an agent's exit code or narrative alone.

Required evidence bundle:

- Non-empty, scoped Git diff and changed-file manifest proving no unrelated runtime/deploy changes in docs-only stages.
- Source commit, branch, PR, reviewer identities, approvals, and final merge commit.
- Machine-readable model release manifests and artifact digests.
- Full build/test command, exit status, test counts, and failure output when applicable.
- Database migration plan, schema diff, RLS policy dump, rehearsal output, row-count/invariant checks, and compensation result.
- API/OpenAPI or schema snapshots and backward-compatibility diff.
- Synthetic replay fixtures with input/config/snapshot/output/manifest hashes.
- RLS/authorization matrix and privacy log-redaction proof.
- Preview browser traces and screenshots; production smoke JSON with timestamps and HTTP outcomes.
- Telemetry counter references and a captured internal-shadow observation window (Amendment A3/A4).
- Rollback rehearsal evidence showing prior version activation and preserved historical replay.
- Explicit statements that no secrets or real customer payloads are included.

Evidence lives in the implementation/release PR or a linked immutable artifact with checksum. Vercel, Supabase, and external evidence must be linked back to the GitHub PR because GitHub is the state index and approval record.

## 17. Production Approval Gate

Production deployment is forbidden until every mandatory item is checked by the named authority:

- [ ] Owner approves product scope, user-visible promise, rollout cohort, retention default, admin/support access, and non-goals.
- [ ] Owner securely identifies the one Admin account and two Owner accounts by immutable user ID; no email addresses or credentials are committed to GitHub.
- [ ] Owner approves the `admin > owner` capability matrix, account lifecycle, Model/App/Skill category taxonomy, grant precedence, signup approval/abuse controls, and recovery policy.
- [ ] Owner confirms the internal-beta privacy policy: Admin has full audited visibility into Owner registration, usage, and private product data; Owners remain mutually isolated.
- [ ] All three real users pass production login verification and exactly match approved roles/grants before model-run rollout.
- [ ] Natural-language admin adversarial review, confirmation binding, transaction rollback, and audit evidence pass independently.
- [ ] Claude CTO review approves version/artifact strategy, canonicalization, schema/RLS, replay isolation, migration safety, and rollback design.
- [ ] Builder provides implementation evidence and declares all deviations from this spec.
- [ ] Independent evaluator (not the code-writing agent) reviews diff, runs gates, challenges tenant isolation/reproducibility, and records verdict.
- [ ] Five of five golden model gates pass; any approved deviation is documented by model owner.
- [ ] Required GitHub checks are green and branch protection/approval requirements are visible.
- [ ] Migration rehearsal, backup/restore or compensation procedure, and storage estimate pass.
- [ ] Security/privacy review finds no cross-user access, secret exposure, formula leakage, or replay network access.
- [ ] Preview verification and rollback rehearsal pass with evidence.
- [ ] Telemetry counters and zero-tolerance invariant probes are live before internal-shadow traffic; real-time paging arrives with the Decision-2 transitional-architecture increment (Amendment A3).
- [ ] Vercel project/domain/source commit and Supabase migration target are independently verified.
- [ ] Owner gives an explicit, time-bounded production approval referencing the exact commit/deployment plan.

Approval to merge implementation is not approval to deploy. Approval to the internal shadow phase is not approval to GA. osstack remains in propose mode and cannot grant owner approval.

## 18. Responsibility Boundaries

| Actor | Accountable responsibilities | Must not do without explicit authority |
|---|---|---|
| **Owner** | Final product decisions; scope, retention, access, model release, migration, rollout, production deploy, rollback, GA, and rename approvals | Delegate irreversible/product-policy approval to an agent or osstack |
| **Codex** | Product spec, acceptance/evidence design, codebase/GitHub fact verification, and independent evaluation when it did not write implementation | Self-approve its own implementation; deploy or change production from this spec task |
| **Claude** | CTO architecture/security/operability review; may act as Builder only in a separately approved implementation task | Treat CTO review as implementation authorization; sign off code it wrote |
| **Opus** | High-risk design challenge/model-domain reasoning when explicitly assigned; produce review evidence and alternatives | Make owner decisions, mutate production, or silently expand scope |
| **osstack** | Track queue/status/evidence under repo policy; render contracts; propose work and run approved gates | Unattended code writing, auto-apply, production deploy, secrets, destructive Git, or approval substitution |
| **GitHub** | Unique trusted state index for issues, PRs, commits, review decisions, checks, and evidence links | Serve as runtime telemetry or prove deployment merely from a merged PR |

Role separation is mandatory: the implementation Builder cannot be the final Evaluator. Under the osstack execution directive the operative arrangement is: Opus sub-agents build under Execution Contracts; a different Opus instance cross-reviews; Fable 5 (Claude, CTO) is the final technical reviewer; Codex provides independent product-side evaluation (Amendment A5). Any exception requires an explicit owner decision and another independent evaluator.

## 19. Claude CTO Review Checklist

The draft PR must request Claude review of this document only, with no business implementation trigger.

- [ ] Baseline facts match `main`, Issue #2, PR #3/#4, deployment docs, and osstack policy.
- [ ] Mac mini/quick tunnel is clearly transitional and excluded from the durable target architecture.
- [ ] Version identity covers definitions, defaults, schemas, artifact, commit, and activation state.
- [ ] JCS/SHA-256 and numeric/date rules are sufficient for cross-runtime deterministic evidence.
- [ ] Replay cannot fetch network data or silently fall forward to another version.
- [ ] Data model supports atomic success, idempotency, immutable payloads, provenance, and audit events.
- [ ] RLS and admin/support boundaries prevent cross-tenant payload access.
- [ ] Authentication is correctly described as currently broken/unverified for all three real users, not merely an entitlement problem.
- [ ] Open registration remains pending/no-access until Admin approval and cannot bootstrap privileged roles.
- [ ] Admin/Owner semantics and the two-Owner capability ceiling are explicit and enforceable.
- [ ] Admin full Owner-data visibility is explicit, server-mediated, audited, and does not weaken Owner-to-Owner isolation.
- [ ] Natural-language administration is constrained to structured preview/confirm/apply, with CLI/website sharing one typed policy service.
- [ ] Legacy `memory_items` behavior is honest and backward compatible.
- [ ] Migration and compensation plan avoid destructive rollback.
- [ ] Rollout flags, telemetry counters, zero-tolerance invariants, shadow-phase criteria, and rollback are operationally actionable.
- [ ] Acceptance criteria can be automated and evidence can be reviewed in GitHub.
- [ ] Scope excludes formula changes, durable research hosting, runtime work in this PR, OsbornPA, and repo rename.
- [ ] Implementation slices preserve Builder/Evaluator separation.

## 20. Open Questions Requiring Owner Decision

This section tracks six decision areas. Q2 and the role portion of Q3 are now decided by the owner; the remaining questions and the category/grant portion of Q3 are blocking. Each entry records current decision state, options where applicable, recommendation, risks/trade-offs, and the latest required stage.

### Q1 — Retention period
- **Question:** Retention for run payloads, artifacts, audit events, and idempotency keys.
- **Options:** (a) explicit internal-preview policy now (e.g. 365 days for run payloads/artifacts, 30 days for idempotency records), formal legal/business policy before GA; (b) indefinite retention until a policy exists; (c) short uniform TTL.
- **Recommendation:** (a).
- **Risks / trade-offs:** (b) accumulates unbounded confidential data with no deletion story; (c) silently breaks the reproducibility promise when artifacts outlive payloads or vice versa — retention must be co-extensive across artifact, schema, payload (Section 9).
- **Latest decision stage:** before Increment 2 migration seeding (retention defaults are encoded in schema comments and ops policy); GA additionally requires the formal policy.

### Q2 — Admin visibility into Owner-private data
- **Decided:** during internal beta, the sole Admin can view all Owner registration/profile data, permissions, usage records, model inputs/outputs, runs, and other product-private information. Owners cannot view one another.
- **Control requirement:** every Admin read is server-mediated, purpose-labeled, and audited; the service-role credential is never exposed to the client.
- **Future-stage reservation:** public-beta/open-stage privacy may narrow Admin visibility through a versioned `access_stage_policy`, migration, updated consent/notice, and owner approval. Existing audit history is preserved.
- **Latest decision stage:** decided for internal beta; any change requires a later explicit privacy-policy decision before the affected stage launches.

### Q3 — Owner capability and Model/App/Skill category matrix
- **Decided:** the product owner's account is the only `admin`; the other two approved real users are lower `owner` users; public registrations remain pending/no-access until Admin approval.
- **Still required:** which Model/App/Skill categories exist, which resources belong to each category, and which categories/resources each Owner may see and use. The legacy tier seed grants `model:dcf`, which does not match the five registry IDs and must be explicitly retired or mapped.
- **Recommendation:** use explicit per-user category/resource grants for the three-user launch; do not carry `free|pro|admin` wildcard tiers into the new authorization decision path.
- **Risks / trade-offs:** broad owner wildcards undermine the request for category management; leaving the legacy tier path active creates two conflicting policy engines.
- **Latest decision stage:** before the Production Readiness Increment migration rehearsal and production bootstrap.

### Q4 — Persistence-failure UX (fail-open vs fail-closed)
- **Options:** (a) fail closed on the new run endpoint once the saved-history promise is enabled (503, retriable, never claim saved); optionally retain a separately labeled legacy compute fallback that explicitly does NOT save; (b) fail open (compute anyway, warn).
- **Recommendation:** (a).
- **Risks / trade-offs:** (b) silently breaks the core promise exactly when infrastructure is degraded — the failure users will remember; (a) trades availability for honesty, correct for a professional evidence tool.
- **Latest decision stage:** before Increment 2 (the write-path error contract implements it; FR-R4 and the failure table already assume fail-closed).

### Q5 — Baseline version numbering
- **Options:** (a) `1.0.0` for the four golden-covered models (`msm`, `blth-dcf`, `dc-idc`, `logistics-dev-core`) and `0.9.0` for `income-hold` until its golden lands, after which it releases as `1.0.0` (AC-03 gates it); (b) `1.0.0` for all five; (c) `0.x` for all.
- **Recommendation:** (a) — CTO refinement of the original per-model proposal.
- **Risks / trade-offs:** (b) certifies an unverified model at parity with verified ones; (c) understates four models that reproduce Excel golden truth. (a) makes the coverage gap visible in the product itself.
- **Latest decision stage:** before Increment 1 release-manifest creation (versions are stamped there).

### Q6 — Canonical runtime / artifact executable lifetime
- **Options:** (a) artifact retention ≥ run retention, with periodic (e.g. quarterly) restore/replay probes owned by the model owner; (b) best-effort.
- **Recommendation:** (a). With Amendment A1 (versioned in-repo source modules) the artifact store is git itself, so the practical cost is running the replay probe suite on a schedule.
- **Risks / trade-offs:** (b) lets replay silently rot — `unavailable` grows without anyone noticing until an audit needs it.
- **Latest decision stage:** before GA (probe cadence is an ops commitment recorded in the runbook).

## 21. Retro and Independent Repository Rename Plan

### 21.1 Production increment retro

Within five business days after GA (or rollback), owner, Builder, Evaluator, operator, and model owner review:

- adoption and run-history usage;
- persistence SLO, replay identical/drift/unavailable rates, latency, and storage growth;
- incidents, rollbacks, authorization denials, projection repair, and operator toil;
- whether acceptance evidence predicted production behavior;
- deviations from the spec and debt accepted;
- user feedback on version/history/replay comprehension;
- whether the transitional Mac mini dependency affected any adjacent journey;
- continue, adjust, or revert decision with owners and deadlines.

The retro is a GitHub issue or document linked from the release PR. It closes only after actions have owners and target dates.

### 21.2 Repo rename, separately planned after retro

The `re-fund-ai` to OsbornModel-aligned repository rename is **not part of this increment and must not be executed now**. After the retro, create a separate owner-approved plan covering:

- target repository/package/service names and naming inventory;
- GitHub redirects, clone URLs, branch protection, Actions, apps, webhooks, deploy keys, and CODEOWNERS;
- Vercel Git integration/project linkage and `osbornmodel.com` continuity;
- Supabase, environment variables, scripts, launchd labels, cloudflared references, local worktrees, docs, badges, and osstack repo identity;
- external consumers and rollback/communication plan;
- proof that rename does not change model artifacts, run hashes, deployment domain, or history access.

Rename approval is independent of the retro outcome, implementation merge, and production approval.

## 22. Fact Verification Record

Originally verified on 2026-07-12 against GitHub and the worktree created from `origin/main`; access-policy amendment state refreshed later the same day:

- Original audit baseline: `88c946b` (merged PR #4); PR #3 merge commit `a93a7ff`; PR #1 merge commit `1619fb3`.
- Current amendment baseline: `main` `da2a779`, including merged PR #5 at head `b924e2d`, PR #6, and PR #7.
- Open Issue: #2, OsbornModel read-only audit.
- Merged deployment corrections: PR #3 and PR #4.
- GitHub Actions on `main`: no workflow runs; repository contains no `.github/workflows` files.
- `.osstack/repo.yaml`: product OsbornModel, Vercel preview/production, `verify_command` build plus test.
- `.osstack/policy.yaml`: propose-only; approvals required for scope, dependencies, CI, migrations, and production deploy.
- Code audit locations: `portal-v2/lib/engine`, registry compute API, Supabase migrations `0001`-`0004`, auth/access helpers, memory store/API, research-backend queue/database/routes/fresh-data, and ops supervision/tunnel scripts.

This record describes the audited baseline, not future production state. Any implementation must refresh GitHub, deployment, test-count, and operational facts before approval.

## 23. CTO Amendment Log (2026-07-12)

Applied by Fable 5 (CTO) directly to this document under explicit owner authorization (recorded in the owner's instruction of 2026-07-12 and in the PR #5 review thread). Scope of the authorization: technical clarifications, architecture constraints, acceptance-criteria precision, and risk controls only — no change to product goals, user journeys, or the acceptance promise; no owner decision pre-empted.

| # | Sections touched | Change | Rationale |
|---|---|---|---|
| A1 | 8.1, (9 unchanged but now satisfiable) | Defined the artifact retention strategy: versioned in-repo source modules, digest over canonicalized sources, all released versions ship in every deployment | Replay requires executing the ORIGINAL version; the spec previously never said how old versions remain executable — this was the largest unresolved implementation risk |
| A2 | 8.6, 8.7, 8.8, 7 (one row annotated) | Deferred `data_snapshots`/`model_run_snapshots`/`provenance_records` tables and event hash-chaining to the first data-dependent-model increment; kept all field-level contracts, empty-set hash semantics, and `provenance_status` | The five models are deterministic and local-data-only (the spec itself records empty snapshot sets); building three tables + ingestion/licensing rules for data that cannot exist yet is speculative generality |
| A3 | 14.3, 16, 17, 19 | Replaced time-window SLO paging with mandatory structured telemetry + zero-tolerance invariants enforced in CI/preview/shadow probes + daily counters review; real-time alerting lands with the Owner-Decision-2 transitional-architecture increment | At single-digit daily users a 99.9%/15-min paging SLO is statistically meaningless noise; the invariants that matter are preserved where they can actually fail |
| A4 | 14.1, 13 (Increment 4), 16, 17, 19 | Rollout simplified to preview → internal allowlist shadow (100% result comparison) → owner GA decision; percentage canary/ramp stages removed until the user base makes them observable | Percentage cohorts over a handful of users are fiction; the four feature flags remain the real rollback mechanism |
| A5 | 18 | Corrected the role-separation sentence to the operative osstack arrangement: Opus builds under Execution Contracts, a different Opus cross-reviews, Fable 5 is final technical reviewer, Codex is independent product-side evaluator | The previous sentence named an arrangement that contradicts the merged execution directive; the invariant (Builder ≠ final Evaluator) is unchanged |
| A6 | 15 (AC-20, AC-21) | Annotated that adding CI (`ci` category) and introducing Playwright (`dependencies` category) each ride an explicit owner approval inside their increment per `.osstack/policy.yaml` | Prevents the acceptance criteria from being read as pre-authorization for owner-gated changes |

Additionally, Section 20 was restructured (owner authorization item 6): each open question now states options, the joint recommendation, risks/trade-offs, and the latest stage at which the decision must exist. All six remain **blocking owner decisions** — none is decided by this document.

## 24. Owner Authentication and Administration Amendment (2026-07-12)

This amendment records the owner's correction after the first draft and CTO amendments:

- production registration is not open and the existing password login is not usable by the three real users;
- the immediate state must not be summarized as an entitlement-only problem;
- registration should open, but identity creation does not imply model authorization;
- the product owner's existing account is the sole bootstrap Admin / Root;
- the other two verified users are lower `owner` users;
- a natural-language website or CLI must manage per-Model/App/Skill-category access;
- Admin has full audited visibility into Owner registration, usage, and private product data, while Owners remain mutually isolated.

The spec resolves the security-sensitive implementation defaults as pending/no-access signup, immutable-ID bootstrap, CLI-first administration, structured preview plus explicit confirmation, transactional apply, and append-only audit. These defaults remain subject to owner approval at the production gate and do not authorize runtime work in this docs-only PR.

## 25. Internal-beta Access and Privacy Clarification (2026-07-12)

The owner clarified the final internal-beta policy after Section 24:

- registration is open, but every new account remains pending and cannot use the product until Admin approval;
- the approved product cohort currently remains exactly three people;
- the product owner's account is the sole `admin`, displayed as Admin / Root;
- the other two approved accounts are `owner` and receive explicit Model/App/Skill category or resource grants;
- Admin can view all Owner registration, permission, usage, input/output, run-history, and other private product data;
- Owners cannot view one another's data;
- Admin approval, permission mutations, and Admin reads of Owner-private data are audited;
- future public-beta/open-stage behavior is reserved through versioned access-stage policy, not hard-coded user identities.

This clarification supersedes any recommendation in the PR history that registration should be closed or that Admin requires break-glass access to Owner data. It does not authorize implementation, migrations, production configuration, deployment, or expansion beyond the three approved internal-beta users.
