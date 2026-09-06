# Finance playground F5 implementation and verification handoff

Status: implemented as uncommitted working-tree changes for osstack artifact verification and merge. No commit, migration application, production deployment, external provider call or account connection was performed. The retry read `OSSTACK_ITERATION_FEEDBACK_FILE` and resolved its blocking ESLint configuration issue; details below.

## Delivered behavior

`/finance#portfolio-review` is one shared document/editor/result/history space for:

| Capability | API | Independent feature flag | Pinned version |
|---|---|---|---|
| `equity.transaction-comps` | `/api/finance/transaction-comps` | `FINANCE_TRANSACTION_COMPS_ENABLED` | 1.0.0 |
| `finance.portfolio-diagnosis` | `/api/finance/portfolio-diagnosis` | `FINANCE_PORTFOLIO_DIAGNOSIS_ENABLED` | 1.0.0 |
| `finance.investment-review` | `/api/finance/investment-review` | `FINANCE_INVESTMENT_REVIEW_ENABLED` | 1.0.0 |

The 估值与交易 and 持仓与复盘 cards point to this shared workbench. Page access, available mode buttons and APIs enforce each exact skill grant independently. Every capability also requires `RUN_PERSISTENCE_ENABLED`, `RUN_HISTORY_ENABLED`, `RUN_REPLAY_ENABLED`, and `FINANCE_TRIAL_EVENTS_ENABLED` to equal `true`; defaults remain closed. No grants or environment configuration were added.

The shared document contains explicit source-document IDs, locators, dates, periods, bases, units, currencies and coverage labels on every record. One click saves the fixed synthetic fixture. JSON upload/editing and exact-template CSV replacement of deals, positions or quotes update the unsaved preview immediately. CSV templates use the existing source document IDs; additional documents and nested review facts/bars can be edited in JSON. Uploads normalize coverage to user-provided. Unsaved results cannot masquerade as retained exports. Saved JSON/CSV/HTML downloads and feedback evidence reference the same owner run; history refresh/detail and replay retain original input and mode. A failed save retains the idempotency key for response-loss recovery.

Transactions disclose stage, control percentage, selected price-source cohort and locator, announcement/signing/completion dates, 100%-equity basis, equity value, EV bridge, revenue/EBITDA denominators with period/unit/currency, and any supplied FX provenance. Unsupported stages, minority control, stake consideration, absent/invalid price or financial fields, stale records, missing FX, cross-currency records and mismatched bases/units/periods are excluded with reasons. Cross-currency records stay excluded even with FX data. Completed comparable deals report included/excluded counts, median, min/max, quartiles and sample size. Empty samples have unavailable statistics. No targets or recommendations are generated.

Portfolio diagnosis uses only bounded caller positions and quotes. Supported ticker syntax is CNY A-share suffixes, HKD HK suffixes and bounded US ticker syntax; this is not verification against a live listing service. Currency conflicts and unsupported syntax are explicit gaps. Quotes must match currency/unit/basis/period and the supplied as-of. Zero/closed holdings do not contribute open market value. Realized and quoted unrealized P&L, top-one/top-three weights and HHI remain per currency, with missing-price/partial-coverage disclosure. Zero-cost percentage P&L is unavailable. There is no cross-currency total or allocation suggestion.

Review records contain a cloned prior decision snapshot with original timestamp, action, confidence, thesis, ticker/market and source, alongside caller outcome facts/bars. No decision update path exists. Each new save is a separate immutable F0 run. 5d/20d/60d means base plus 5/20/60 supplied observations, not calendar days; callers remain responsible for observation completeness. Insufficient observations, invalid base/endpoint/intermediate prices or incompatible dimensions produce null/unavailable windows, not zero. A genuine flat return is zero. Action direction, hold and confidence buckets describe the prior decision, not a new instruction or causal conclusion.

## Source, artifact and storage

Exact source repository verified: `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2`, HEAD and commit object `49c72dd654204251a38de06cdd85e84dde2b287d`.

Minimal vendored extraction is in `portal-v2/lib/finance-kernels/portfolio-review/`. `PROVENANCE.md` enumerates extraction boundaries and original Git blob hashes; `LICENSE` retains the exact MIT notice. `transaction-comps-demo.json` is verbatim upstream, while `fixture.json` is the explicitly normalized shared synthetic sample. `GOLDEN.md` supplies independent arithmetic vectors. Upstream tests retain transaction, diagnosis, review and unrealized-P&L cases. Production code has no dependency on the source repository, its service/Supabase/market-data/agent/Alpha modules, or a desktop runtime.

The shared artifact digest is recorded in `manifest.json` and migration `0025_finance_portfolio_review.sql`. Hashing covers the listed kernel/schema/adapter/runtime/route/fixture/license bytes using filename + NUL + bytes + NUL. A separate test freezes extracted bytes independently of manifest changes. Migration 0025 registers all three release identities and installs a before-insert trial binding trigger. It creates no new run/event/account system. All 0001–0024 bytes were independently compared with HEAD and remain unchanged; the existing byte-immutability test now includes 0025.

F5 reuses the existing F0 `RunStore`, cookie-bound owner history/RLS, immutable `model_runs`, canonical hashing, trial metadata and trusted event stores through narrow composition adapters. Retained reads validate owner, model, exact skill, active/retired artifact status, all pinned schema/engine/adapter versions and digests, input/request/config/provenance/manifest hashes, submitted/effective envelopes, source references, artifact inventory, recomputed full result and recomputed display summary. A modified decision snapshot fails full recomputation even if its output hash is also changed. Generic history/replay/event paths include the same per-skill guards and owner checks; the administrative history path does not grant cross-owner F5 access.

Skill API rate limits run before body parsing, with 64 KiB UTF-8 streaming bounds and strict nested schemas/collection limits. The generic event route now authenticates owner/per-skill access before parsing and uses a stricter 8 KiB streaming byte bound. CSV uses formula-prefix protection and RFC4180 escaping; HTML text is escaped and downloads use attachment/nosniff/CSP sandbox headers. Event append failure prevents artifact delivery and success evidence.

## Verification results

All commands used Node **22.23.1** from `/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin`. Dependencies installed from local npm cache; no dependency manifests or lockfiles changed.

| Check | Result |
|---|---|
| Portal full `npm test` | **1,937 passed, 1 existing cloud integration skip**, 191 passing files + 1 skipped file. Includes F0–F4 and 23-app catalog/runtime regressions. |
| F5 plus existing generic-event route tests | **150 passed**, including 144 F5 tests. |
| Portal `npm run lint` | **0 errors, 191 existing warnings**; no F5-file warnings. |
| Portal normal `npm run build` | Blocked by unavailable Google Fonts network fetch. |
| Portal Turbopack + offline font response | Blocked by sandbox `binding to a port: Operation not permitted`. |
| Portal offline-font `npm run build -- --webpack` | **Passed**: optimized compilation, TypeScript, page-data/static-page generation and route inventory. |
| Research backend `npm run build` | **Passed**. |
| Research backend full `npm test` attempt | Socket-dependent `rm2-shadow-smoke.test.ts` stalled in this sandbox and was interrupted; no passing full-suite claim. |
| Research backend excluding that one file | 516 passed, 10 existing conditional skips; 3 `production-refusal.e2e` cases failed with `listen EPERM`. |
| Research backend excluding both socket-dependent files | **516 passed, 10 existing conditional skips**, 60 passing files + 3 skipped files. |
| Real Chromium offline UI harness | Launch blocked by sandbox `bootstrap_check_in ... Permission denied (1100)` before page load. No screenshot or real-browser pass claimed. React/DOM interaction tests passed. |
| Migration/source/artifact integrity and `git diff --check` | **Passed**. |

The excluded backend files were not edited or disabled in source. Existing skipped suites require their original Docker/PostgreSQL/cloud test infrastructure. Browser, socket-dependent and real font-delivery checks remain for an environment that allows those operations. No production or real database round trip was used; A/B ownership, persistence failures, response-loss recovery, events and replay were exercised with the production adapters and in-memory/mock storage ports.

### Reproduce

From repository root, prepend the pinned Node bin directory to PATH, then:

```sh
npm --prefix portal-v2 run lint
npm --prefix portal-v2 test
npm --prefix research-backend run build
npm --prefix research-backend test
```

For the explicit offline diagnostic build (does not change application fonts or prove font delivery), from `portal-v2`:

```sh
NEXT_FONT_GOOGLE_MOCKED_RESPONSES="$PWD/tests/portfolio-review/offline-font-responses.cjs" npm run build -- --webpack
node tests/portfolio-review/browser.verify.mjs
```

The browser harness mounts the actual React component and generated CSS with synthetic mocked internal API responses, aborts network requests, exercises mode switching/sample/unsaved changes/save/replay/feedback and checks 320/768/1024/1440 widths. It needs a permitted Chromium launch, not an HTTP server. It is UI-only evidence; API authorization is verified separately by route and real composition-boundary tests.

If the same socket sandbox applies, the bounded backend command is:

```sh
npm --prefix research-backend test -- --exclude tests/rm2-shadow-smoke.test.ts --exclude tests/production-refusal.e2e.test.ts
```

Raw verification logs from this session are under `/private/tmp/f5-tests-final.log`, `/private/tmp/f5-lint-final.log`, `/private/tmp/f5-build-final.log`, `/private/tmp/f5-backend-build.log`, `/private/tmp/f5-backend-tests-final.log`, `/private/tmp/f5-backend-tests-bounded.log`, and `/private/tmp/f5-browser.log`. They are ephemeral; the result and limitation summary above is the retained evidence.

## Artifact verification / merge notes

Use `manifest.json` as the final digest authority. Apply only additive migration 0025 through the normal authorized database workflow after artifact review; it deliberately fails if an existing release identity conflicts. Enable each desired skill flag only with its corresponding entitlement and all F0 flags. Rollback means disabling the affected skill flag while retaining immutable history. Do not rewrite historical migration bytes, change a retained decision, or claim live coverage.

Working-tree changes are intentionally uncommitted. Remaining verification limitations are environmental, explicitly listed above; no deployment was attempted.

## Artifact-verifier retry (2026-09-05)

The feedback file reported one blocker: `npm run lint` failed because the global `react-hooks/set-state-in-effect` warning override applied to the F5 `.cjs` offline-font helper, while Next 16 registers the React Hooks plugin only for `**/*.{js,jsx,mjs,ts,tsx,mts,cts}`. Reproduced the error before editing. Scoped only that override to Next's matching file pattern; no rule was disabled and no source/test path was ignored. Added an executable ESLint regression in `tests/lint-config.test.ts` that resolves a CommonJS helper and verifies React source still enforces Rules of Hooks as an error and set-state-in-effect as a warning. Dependency manifests, lockfiles, F5 artifact bytes and migration digests did not change in this retry.

Fresh pinned-Node results after the fix:

- Portal lint: exit 0, 0 errors / 191 existing warnings.
- Portal full tests: 1,937 passed / 1 existing skip (includes the new config regression).
- Normal portal build: failed fetching the three configured Google Fonts in the restricted environment.
- Offline-font webpack diagnostic build: passed compilation, TypeScript and page generation.
- Backend build: passed. Full test attempt encountered three socket `listen EPERM` failures and stalled in the socket-dependent smoke suite; interrupted. Bounded run excluding the two previously identified socket-dependent files: 516 passed / 10 existing skips. Neither file was modified or disabled in source.
- Reverified exact source HEAD plus all seven original source blob SHA-256 values; migration 0001–0024 bytes match HEAD. `git diff --check` passes.

Retry logs: `/private/tmp/f5-retry-lint-before.log`, `/private/tmp/f5-retry-lint-final.log`, `/private/tmp/f5-retry-tests-final.log`, `/private/tmp/f5-retry-build.log`, `/private/tmp/f5-retry-build-offline.log`, `/private/tmp/f5-retry-backend-tests.log`, `/private/tmp/f5-retry-backend-bounded.log`. The normal build/full backend gate remains environment-limited as described above; the diagnostic successes do not claim that gate passed. Changes remain uncommitted for artifact verification and merge.
