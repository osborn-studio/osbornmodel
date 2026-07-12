# OsbornModel — Model Versioning & Reproducible Run History: Technical Architecture (Increments 0–1, forward view 2–3)

Status: CTO architecture, final-reviewed by Fable 5; gates Opus dispatch for Increments 0/1
Date: 2026-07-12
Author: Fable 5 (CTO)
Upstream: `docs/PRODUCT_UPGRADE_SPEC_MODEL_VERSIONING_RUN_HISTORY.md` @ `b924e2d` (approved
by owner 2026-07-12 with all §20 decisions; see PR #5 record), osstack execution directive §7.
Baseline: `main @ 78f5dc7`. Grounded in code, not the spec alone — every constraint below
cites the file it came from.

## 1. Verified implementation constraints (read from source at baseline)

| Fact | Source | Consequence |
|---|---|---|
| Compute route runs on **edge runtime** (`runtime = "edge"`) | `portal-v2/app/api/models/[modelId]/compute/route.ts` | Hashing must use Web Crypto (`crypto.subtle`); JCS canonicalization must be pure JS; no Node `fs`/`crypto` in the run path; Supabase JS client works on edge |
| `ModelDefinition = { id, …meta, inputs: InputField[], outputs, compute }` — **no version field** | `lib/engine/types.ts`, `lib/engine/registry.ts` | Version metadata is a pure additive type extension |
| Registry is a flat `Record<string, ModelDefinition>` built from 5 static imports | `lib/engine/registry.ts` | Version resolution layers on top without changing `getModel/listModels` call sites |
| Validation is `validateInputs(model, inputs)` with empty→default and `.finite()` hardening | `lib/engine/validate.ts` | The SAME function must produce `effective_input` for both legacy compute and the future run endpoint (spec §12.3) |
| Entitlement enforced server-side via `assertEntitled("model", modelId)`; middleware is coarse session-presence only | `lib/auth-server.ts`, compute route | Run/replay endpoints reuse `assertEntitled`; no new auth surface |
| Migrations are plain SQL, numbered `0001–0004`, in `portal-v2/supabase/migrations/`; RLS pattern `user_id = auth.uid()` established | `supabase/migrations/0004_memory.sql` | Increment 2 follows the same file convention; RLS policy shape is proven |
| `memory_items` writes use injectable-client helpers (`saveMemoryWith(client, …)`) and edge writes require `after()` | `lib/memory/store.ts`, memory of `lib/after-response.ts` | The run-persistence write path must NOT copy the fire-and-forget pattern — runs are transactional, not best-effort (spec FR-R4) |
| Verify gate: `cd portal-v2 && npm run build && npm test` (165 tests, Vitest); no GitHub Actions; lint broken (no flat config) | `.osstack/repo.yaml`, audit Issue #2 | Every increment PR must keep this gate green locally; CI addition is a separate owner-gated change (spec AC-20/A6) |

## 2. Architecture decisions (ADR-style, decided here)

### ADR-002 — Version identity & artifact retention: eager digest pinning, lazy physical versioning

**Decision.** Spec A1 fixes the strategy family (versioned in-repo source modules). Within it:

1. Each model's CURRENT module set (`definition.ts`, `defaults.ts`, `compute.ts` under
   `lib/engine/models/<id>/`) **is** the source of its active version. No file moves in
   Increment 1.
2. A single release manifest `lib/engine/releases.json` records, per model:
   `{ modelId, version, status, inputSchemaVersion, outputSchemaVersion,
   engineArtifactDigest, sourceCommitSha, releasedAt, changelog }`.
   `engineArtifactDigest` = SHA-256 over the JCS-canonicalized concatenation of the
   version's source files (path-sorted, path-prefixed).
3. CI/test recomputes the digest from the live module files and fails on mismatch
   (spec AC-02): editing compute/defaults/schema without a version bump is impossible
   to merge.
4. **Physical versioned directories** (`lib/engine/models/<id>/<version>/`) are created
   **copy-on-release**: the FIRST time a model releases a version ≥ 2, the release
   procedure first snapshots the outgoing version's files into its versioned directory
   and registers it in a version-aware resolver. Until then, `(id, activeVersion)`
   resolves to the current module.

**Why not eager directories now?** Moving all 15 files into `<id>/1.0.0/` today churns
every import for zero functional gain — with one released version per model, digest
pinning already proves immutability and replay trivially resolves to the only version.
The copy-on-release step is codified in the release runbook section of this doc and
enforced by a registry invariant test (every non-active manifest entry must have a
resolvable versioned module). This is the "minimal implementation that supports future
evolution" the owner mandated.

**Baseline versions (owner Q5):** `msm`, `blth-dcf`, `dc-idc`, `logistics-dev-core` =
`1.0.0`; `income-hold` = `0.9.0`.

### ADR-003 — Canonicalization & hashing on edge

- `lib/engine/canonical.ts`: pure-TS RFC 8785 (JCS) serializer (object keys sorted,
  ECMAScript number formatting, no NaN/Infinity — inputs already rejected by
  `.finite()` validation; a explicit non-finite guard throws before serialization).
- `lib/engine/digest.ts`: `sha256Hex(bytes)` via `crypto.subtle` (edge- and Node-test
  compatible).
- AC-08 vectors: fixture file of (object → canonical string → hash) triples, including
  key-order permutations, unicode, negative zero, and large/small numbers, run under
  both Vitest (Node) and an edge-runtime smoke in preview.
- These two modules are dependency-free and shared by Increment 1 (digests) and
  Increment 2 (run hashes) — write once in Increment 1.

### ADR-004 — income-hold golden strategy (0.9.0)

`income-hold` has no Excel golden truth today. For its `0.9.0` activation, Increment 1
adds a **characterization suite** (locks current outputs for a spread of realistic input
vectors, explicitly labeled `characterization — NOT Excel-verified`). This satisfies
"golden coverage before activating its version" (spec §13 Inc 1) at the 0.9.0 maturity
level while making the verification gap impossible to miss. Promotion to `1.0.0`
requires owner-supplied Excel golden truth and is a separate release (owner Q5 record).

### ADR-005 — Increment 2 data-model projection (forward view only, NOT dispatched now)

Three tables (not nine — spec A2 already deferred snapshots/provenance):
`model_versions` (mirror of releases.json rows, seeded by migration),
`model_runs` (spec §8.2 fields minus deferred snapshot refs; inputs/outputs/config as
three JSONB columns `submitted_input`/`effective_input`+`defaults_applied`/`result`
folded INTO `model_runs` rather than three child tables — one row per run, one
transactional insert, strictly fewer failure modes at this scale; the spec's "may use
equivalent PostgreSQL names … must preserve these contracts" clause covers this
consolidation, every §8.2/8.3/8.4/8.5 field is present), and `run_events` (append-only).
RLS: `user_id = auth.uid()` on `model_runs`; `model_versions` world-readable metadata
(no formulas — the manifest never contains source); `run_events` service-writable,
owner-readable rows. Fail-closed write path per owner Q4. This section exists so
Increment 1 doesn't paint Increment 2 into a corner; its own contract comes later.

## 3. Over-engineering review (authorization item 3)

Explicitly REJECTED for this product size, with reinstatement triggers:
- eager physical version directories (→ when any model releases version 2);
- three child tables for inputs/outputs/config (→ if payloads need independent
  retention or exceed row-size practicality);
- event hash-chaining, external artifact store, percentage canary, real-time paging
  (already deferred by spec A2/A3/A4);
- a version-resolution service/abstraction beyond one lookup function (5 static models).

Kept because they carry the core promise: digest-pinned immutability, JCS canonical
hashing, idempotency keys, fail-closed atomic persistence, RLS isolation, replay
without network.

## 4. Increment plan (dispatched via osstack Execution Contracts)

### Increment 0 — baseline evidence (docs/fixtures only; contract `inc0`)
Deliverables, all under `docs/evidence/2026-07-12-baseline/`:
1. Verify-gate transcript: exact `npm run build && npm test` output summary (counts,
   duration, commit) — machine-readable JSON + human MD.
2. Five model manifests: id, field inventory (key/type/unit/group/default), output
   inventory, golden-fixture inventory (which `*.golden.test.ts` cover it, case counts).
   NO digests yet (canonicalization lands in Increment 1).
3. `income-hold` coverage-gap statement (referencing ADR-004).
4. Shadow-allowlist statement: "profiles where role='admin' (exactly one account)" —
   no email/UUID/token anywhere.
Acceptance: files exist, contain no secrets/PII, verify gate re-run green at the
recorded commit. Docs-only — zero runtime changes.

### Increment 1 — version contract & release evidence (contract `inc1`)
Scope (all in `portal-v2/`):
1. `lib/engine/canonical.ts` + `lib/engine/digest.ts` + AC-08 vector fixtures/tests.
2. `lib/engine/releases.json` + type + loader `lib/engine/versions.ts`
   (`getActiveRelease(modelId)`, `listReleases()`); registry invariant tests
   (unique versions, digest recomputation matches — AC-01/AC-02).
3. Additive `ModelDefinition` meta: `version`, `inputSchemaVersion`,
   `outputSchemaVersion` wired from the manifest (single source: releases.json).
4. API additive changes: `GET /api/models` + `GET /api/models/[modelId]` expose
   `activeVersion` + schema versions; `POST /api/models/[modelId]/compute` response
   adds `modelVersion` (existing `result` untouched — AC-04 snapshot test).
5. `income-hold` characterization suite (ADR-004) + a coverage test asserting every
   registry model has a golden or characterization suite (5/5).
6. UI: model page shows the active version next to the model name (spec §5.1.2) —
   smallest possible presentational change.
Non-goals: no DB, no run persistence, no replay, no new deps, no CI workflow.
Acceptance: AC-01, AC-02, AC-03 (5/5 at declared maturity), AC-04, AC-08; full verify
gate green; version visible in UI and API.

### Increments 2–3 — contracts issued after Increment 1 merges (per spec §13).

## 5. Rollback strategy

- Increment 0: docs — revert commit.
- Increment 1: additive modules + additive API fields + one UI element — revert the PR;
  no data, no schema, no flag state to unwind. `releases.json` deletion restores
  pre-version behavior byte-for-byte (registry falls back to unversioned meta only if
  the loader is absent — i.e., revert removes loader and manifest together).
- Increment 2+ (forward): feature-flag gated (`run_persistence` off ⇒ legacy path),
  additive-only migration, no destructive down-migration (spec §12.1/§14.2).

## 6. Release runbook addition (binds ADR-002 copy-on-release)

To release model `<id>` version `N+1`:
1. Copy current `lib/engine/models/<id>/{definition,defaults,compute}.ts` →
   `lib/engine/models/<id>/<current-version>/` and register the frozen module in
   `versions.ts`.
2. Edit the live module; bump `releases.json` (new version row, digest recomputed,
   `supersedes` set, changelog written; prior row status → `retired`).
3. Golden/characterization evidence for the new version; CI digest check green.
4. Owner (model owner) approves activation in the release PR.
Invariant test enforces: every `retired` manifest row resolves to a frozen module.

## 7. Execution & verification protocol

Per osstack directive: each increment = own branch/worktree + Execution Contract
(`osstack start`) + Opus implementation + different-Opus cross-review + Fable 5 final
review + full verify gate (`cd portal-v2 && npm run build && npm test`) + evidence in
the PR body + merge only after all pass. Budgets and stop conditions live in the
contracts. Escalation triggers per directive §5 (schema changes, security, 3× failures,
confidence loss) come back to Fable 5.
