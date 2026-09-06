# F1 trading-comps implementation and verification

Date: 2026-09-05. Working-tree implementation for artifact verification; uncommitted,
not deployed. F0 and the existing 23-app inventory remain in place.

## Fixed source and extraction

Verified the exact local repository `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2`
has clean HEAD `49c72dd654204251a38de06cdd85e84dde2b287d`. Only the eleven
trading-comps declarations and their helpers, synthetic trading fixture, four
upstream trading tests and MIT license were extracted. Declaration text and
fixture/license bytes were compared with `git show` at this commit.

See [internal provenance](../../portal-v2/lib/finance-kernels/trading-comps/PROVENANCE.md),
[artifact manifest](../../portal-v2/lib/finance-kernels/trading-comps/manifest.json), and
[independent arithmetic](../../portal-v2/lib/finance-kernels/trading-comps/GOLDEN.md).
The vendored module only needs portal-declared dependencies; no source-repository
path, Alpha app, desktop library, provider client or secret is needed at runtime.

## Delivered path

- `/valuation-workbench#finance-valuation` exposes the comps panel only with its
  feature flag and effective `skill/equity.trading-comps` permission. Existing
  valuation cards retain their independent permissions.
- `/api/finance/trading-comps` authenticates and checks entitlement, shared rate
  limits, byte limits and strict schemas on the server. Supported actions are
  sample, normalized run, CSV, replay and JSON/CSV export. No live mode or XLSX.
- One click submits the synthetic fixture. Standard RFC-style CSV supports quoted
  cells and missing numeric facts; maximum 100 peers and 128 KiB request body.
  Users can edit every fact, inclusion and methodology; previews update immediately.
  Only a server-saved result enables export. Failed saves remain visible, and retries
  keep the same idempotency key. Opening history shows the retained server result.
- Outputs show the equity/EV bridge, four separate LTM/NTM multiples, sample count,
  interpolated quartiles, median, explicit exclusions and source/basis gaps.
  Financial amounts and shares use the stated scale, price is currency/share.
  No currency conversion, period pooling or missing-number imputation occurs.
- Immutable owner-scoped runs reuse `SupabaseRunStore`, owner history and existing
  `record_model_run`/`record_model_replay` RPCs. F0 `financeTrial` retains versions,
  artifact digest, server-derived member/run identities, timing, mode, sources,
  input digest and outcome. Export events use the F0 event service and same run ID.
  Replay checks ownership, pinned artifact, retained input/output hashes and mode.
- Migration `0021_finance_trading_comps.sql` adds the pinned model version and binds
  F0 metadata to the database-generated UUID during insert, including replay inserts.
  Historical migrations 0001–0020 are unchanged.

## Enablement and rollback

Default is closed. Enable only after applying migrations through 0021 and verifying
synthetic cloud persistence with ordinary A/B accounts. All five exact string flags
must be `true`: `FINANCE_TRADING_COMPS_ENABLED`, `RUN_PERSISTENCE_ENABLED`,
`RUN_HISTORY_ENABLED`, `RUN_REPLAY_ENABLED`, `FINANCE_TRIAL_EVENTS_ENABLED`.
Grant the existing Skill permission to the intended members using existing access
management. No grants are automatically seeded. Catalog/runtime state and the
workbench use the same flag predicate; live remains false.

Rollback by disabling `FINANCE_TRADING_COMPS_ENABLED`; retain saved history and the
additive migration. No production configuration or database was changed here.

## Verification

All checks used Node 22.23.1 from the requested runtime directory.

- Portal full suite: **1,593 passed, 1 skipped** (155 files passed).
  Includes the 23-app/F0 regressions, independent normal groups, negative/invalid
  EBITDA, missing net debt, currencies, mixed/missing periods, empty peers, changing
  inputs, CSV, HTTP ownership and limits, StrictMode interaction and actual landing
  grant resolver tests. A final focused run additionally verifies the expanded
  successful CSV HTTP workflow and owner-filtered history.
- Portal lint: **0 errors, 191 existing warnings**; focused F1 lint has no warnings.
- Standard `npm run build`: blocked by restricted Google Fonts downloads.
  Turbopack with mocked font responses also hit a sandbox process restriction.
  Diagnostic `npm run build -- --webpack` with temporary mocked Google font
  responses **passed**, including TypeScript and route generation. The temporary
  mocks live outside the repository and are not production font assets.
- Research-backend `npm run build`: **passed**.
- Full backend tests: 520 passed, 10 skipped, 13 failed in two socket-dependent
  files due to sandbox `listen EPERM` / consequent timeouts. Re-run excluding
  `production-refusal.e2e.test.ts` and `rm2-shadow-smoke.test.ts`: **516 passed,
  10 skipped**. No backend code was changed.
- `git diff --check`: passed. Source declaration/byte comparison and artifact digest
  tests passed. Existing GitHub CI already installs from lockfile and builds/tests
  on Ubuntu with exact Node 22.23.1.

The iteration feedback file was read: its blocking findings were the prior builder
timeout/failed execution, with no separate failed code evaluations. This attempt
finishes that working tree and records check results and remaining environment limits.

Not claimed: successful remote CI, real cloud database migration/RLS execution,
live-data availability, browser visual QA, or production deployment. A/B tests use
synthetic owner-scoped store fixtures and the real grant resolver. Cloud acceptance
must confirm migration, save, reload, replay, export and cross-account denial before
enabling the flag. No local application service or tunnel was started successfully.
