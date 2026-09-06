# F6 company-update implementation / verification handoff

Date: 2026-09-05. Working-tree delivery on completed F0–F5; no commit, deployment, environment enablement or database execution performed. No dependency manifests or lockfiles changed. `OSSTACK_ITERATION_FEEDBACK_FILE` was unset in this session.

## Delivered

`research.company-update` is integrated into `/finance#company` alongside the existing onepager. It offers a two-step one-click synthetic demo, owner baseline selector, bounded JSON upload/editing, immediate unsaved preview, old/new metric and prose lineage with source registries/locators, five metric counts, no-change/no-new-evidence states, immutable save, refresh/detail/history, exact replay, JSON/escaped HTML exports and persisted feedback evidence.

Client uploads contain only `{baselineRunId,current}`. The server loads and validates successful immutable owner baselines; browsers cannot replace baseline content. A verified onepager deterministically maps its supplied metrics and valuation to stable keys; a prior update contributes its saved current snapshot. Every saved update retains baseline run id, original output hash, complete resolved baseline and a recomputed snapshot digest. The new run reserves a lineage-depth slot before saving, so a limit failure cannot persist an unreadable run. Ancestor cycles/depth, wrong or failed baselines, foreign ownership, future/non-forward dates, versions, hashes and tampered summaries fail closed. All computation is deterministic and provider-independent.

Key implementation locations:

- `portal-v2/lib/finance-kernels/company-update/`: strict schema, upstream extraction, host arithmetic, source fixture, saved-run verification, routes and license/provenance/manifest.
- `portal-v2/components/company-research/CompanyUpdate.tsx` and `app/finance/page.tsx`: existing company area, immediate preview and durable workflow.
- `portal-v2/app/api/finance/company-update/route.ts`: pinned route adapter; all POSTs consume the shared rate limit before body reading or baseline resolution. Streaming body bound is 64 KiB, with independent collection bounds.
- Existing generic run detail/list/replay/event boundaries: exact update entitlement and flags; owner-only even for admin, saved lineage and recomputed summary validation. Generic replay directs the user to the update workbench instead of invoking a generic model runner.
- `portal-v2/supabase/migrations/0026_finance_company_update.sql`: additive pinned model/skill registration and insert-time baseline/owner/hash/version binding. All 0001–0025 bytes remain unchanged; migration immutability now includes 0026.
- `portal-v2/tests/company-update/`: upstream vectors, schema/kernel, runtime, route, generic event/history, real page grant parity, DOM interaction and offline browser harness.

The exact local source commit and minimal extraction are documented in `portal-v2/lib/finance-kernels/company-update/PROVENANCE.md`. Its stable keys and collision rules are part of version 1.0.0. No runtime dependency on the acquisition repository exists.

## Safety and operational behavior

The new gate is `FINANCE_COMPANY_UPDATE_ENABLED=true`, plus `RUN_PERSISTENCE_ENABLED`, `RUN_HISTORY_ENABLED`, `RUN_REPLAY_ENABLED`, and `FINANCE_TRIAL_EVENTS_ENABLED`, each exactly `true`. Requests assert `skill / research.company-update`. Only the helper that creates a new F2 baseline additionally asserts the onepager entitlement and flag. No grants are added by the migration. Live mode is never available.

F0 immutable storage, request idempotency, trial metadata, output artifacts and event storage are reused. The explicit demo helper is **not** a two-row atomic transaction: baseline success followed by update failure leaves the baseline visible and retryable. Both steps retain stable keys for response-loss recovery. No update is saved before the baseline exists. HTML is escaped, served as a sandboxed attachment, and preview iframes have an empty sandbox. Exports and feedback fail visibly when event persistence fails.

All source text and numbers are supplied facts or explicitly synthetic fixtures. Cross-unit/basis/period/currency arithmetic is incomparable; previous-zero ratios are unavailable rather than infinity. Thesis/monitor labels require human review/confirmation; no monitor, notification, trade, recommendation or causal inference is executed. The page displays “unsaved” until a durable response arrives. Selecting a baseline carries its numeric facts unchanged into a forward-dated draft when the next date is not in the future.

## Verification

All commands use Node **22.23.1** at the requested runtime path. npm dependencies came from the local cache; backend better-sqlite3 was rebuilt offline for that Node ABI.

| Check | Result |
|---|---|
| Portal full tests | 1,989 passed; 1 existing cloud integration skip; includes F0–F5 and 23-app regressions. |
| F6 tests | 52 passed, including exact four upstream cases and DOM interactions. |
| Migration byte immutability | Passed; no changes to 0001–0025. |
| Portal lint | 0 errors; 191 existing warnings; no F6 warnings. |
| Portal default build | Attempted; blocked by restricted Google Fonts downloads. |
| Portal offline-font Webpack diagnostic build | Passed compilation, TypeScript, page generation and route inventory. This does not verify real font delivery. |
| Research backend build | Passed. |
| Research backend full tests | Attempted; existing socket-dependent tests hit `listen EPERM`, and shadow-smoke stalled; interrupted. No full-suite pass claimed. |
| Backend excluding two socket-dependent files | 516 passed, 10 existing conditional skips, 60 passing files + 3 skipped files. |
| Real Chromium offline UI harness | Attempted; sandbox denied browser startup before page load. No screenshot or real-browser visual pass claimed. |
| React DOM interaction tests | Passed synthetic click, baseline selection/upload, immediate preview, dirty export lock and idempotent retry. |

No real database or production round trip was run. SQL is reviewed and statically tested, not applied. Production RLS/trigger execution and real-browser/font acceptance remain environment checks for the authorized artifact/merge workflow.

Reproduce from this worktree with the pinned Node directory prepended to PATH:

```sh
npm --prefix portal-v2 test
npm --prefix portal-v2 run lint
npm --prefix research-backend run build
npm --prefix research-backend test
npm --prefix research-backend test -- --exclude tests/rm2-shadow-smoke.test.ts --exclude tests/production-refusal.e2e.test.ts
```

From `portal-v2`, for the offline diagnostic only:

```sh
NEXT_FONT_GOOGLE_MOCKED_RESPONSES="$PWD/tests/portfolio-review/offline-font-responses.cjs" npm run build -- --webpack
node tests/company-update/browser.verify.mjs
```

The browser harness uses no HTTP server, mocks internal API responses, and blocks network requests. It is UI evidence only, separate from server authorization tests. Raw ephemeral logs: `/private/tmp/f6-portal-tests-final.log`, `/private/tmp/f6-focused.log`, `/private/tmp/f6-lint-final.log`, `/private/tmp/f6-portal-build.log`, `/private/tmp/f6-portal-webpack.log`, `/private/tmp/f6-backend-build.log`, `/private/tmp/f6-backend-tests.log`, `/private/tmp/f6-backend-bounded.log`, `/private/tmp/f6-browser.log`.

Artifact verification should use `manifest.json` as the digest authority. Apply only additive 0026 through the normal separately authorized migration workflow. Rollback is disabling the F6 flag, retaining all immutable runs/events. Working-tree changes are intentionally uncommitted for osstack artifact verification and merge.
