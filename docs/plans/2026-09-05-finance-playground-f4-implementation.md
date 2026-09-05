# F4 implementation and verification handoff

Date: 2026-09-05. Working-tree delivery only; no commit, migration execution, deployment, provider connection, or production grant changes.

## Delivered

`finance.data-search`, `finance.earnings-interpretation`, and `finance.operating-analysis` share `portal-v2/lib/finance-kernels/financial-facts/` at version **1.0.0** and one editable workbench in `/finance`. The 财报与预测 and 共用金融数据 navigation cards link to that workbench. The server passes only independently enabled and entitled modes into the component; switching modes preserves the same normalized draft.

Each capability has a fixed API route under `/api/finance/<capability>` and a separate model/skill identity. There is no dynamic runner. The shared adapter uses the existing F0 `RunStore`, immutable `model_runs`, owner history, replay RPC, `financeTrial` metadata and `trial_run_events`; no new account, queue, run table, or history persistence system.

The editor supports bounded JSON upload, editable JSON, data text queries and exact filters, immediate unsaved previews, a one-click synthetic sample, save, recent owner history, refresh/detail, replay, JSON/HTML export, and helpful/not-helpful feedback with a comment and returned event/run evidence. Exports and replay refer to saved successful runs; dirty previews cannot be exported. Source IDs and human-readable locators are visible in both UI and exported artifacts. HTML renders user text escaped, without active links or scripts, and is served as an attachment with a sandbox CSP.

## Source and release identity

- Verified the exact local source repository `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2` at HEAD **49c72dd654204251a38de06cdd85e84dde2b287d**.
- Extraction used immutable `git show` blobs. Retained only `buildEarningsInterpretation`, `buildOperatingDriverReconciliation`, `buildEarningsCommentaryBridge`, their dependent sourced types/helpers, relevant upstream tests/embedded observation fixtures, and exact MIT notice. No Alpha subsystem was copied.
- Extracted function bodies are unchanged; strict additional policy lives in the portal adapter. Source hashes and boundaries are in [PROVENANCE.md](../../portal-v2/lib/finance-kernels/financial-facts/PROVENANCE.md). Independent expected arithmetic is in [GOLDEN.md](../../portal-v2/lib/finance-kernels/financial-facts/GOLDEN.md).
- The combined fixture is newly authored synthetic data, not a real issuer. There is no runtime/build dependency on the source checkout or any desktop package.
- [manifest.json](../../portal-v2/lib/finance-kernels/financial-facts/manifest.json) pins every shared kernel/adapter file. The three skill versions are separately registered by additive [migration 0024](../../portal-v2/supabase/migrations/0024_finance_financial_facts.sql). Its trigger binds exact model/skill, owner, idempotency key, version/digest, generator, mode and outcome to the existing atomic run insert.
- Migration 0001–0023 bytes were compared directly with HEAD and remain identical. The byte immutability baseline adds only 0024 and its SHA-256.

Final shared release digest: `sha256:b0fd87e88956228f77d2d1e6498fc7d107ffb07e69890665166712cfc254769a`.

## Normalized fact and calculation policies

Every fact has required keys for ID, entity, metric, role, numeric value, monetary marker, currency, unit, period, basis, as-of, source-document IDs and a visible source locator. Missing metadata is explicit `null`/empty source IDs and produces visible gaps. Source references and analysis references must resolve; duplicate IDs/keys, reused contribution facts, role mismatch, unknown fields, unsafe control characters, nonfinite numbers and unsupported precision are rejected.

Limits: 64 KiB request/editor/upload UTF-8 bytes; 128 facts; 32 source documents; 32 earnings metrics/operating drivers; 8 sources per fact/note; 16 claims and 16 inferences; query text 160 characters; result limit 1–128. Fact magnitudes are at most 1e12, with nonzero magnitudes at least 1e-12. Text uses bounded fields. Fiscal periods are `FY2025` or `2026Q2`; values do not encode a hidden scale or currency.

- **Data search:** literal case-insensitive AND terms over ID/entity/metric/source IDs/locator; exact entity, metric, role, currency, unit, period, basis, source-document ID and as-of filters. Stable fact-ID sorting, bounded results. Output coverage is always `supplied-facts-only`; no internet search or provider fetch.
- **Earnings:** actual, prior and consensus/estimate references are independent and optional. Missing actual is never replaced with prior/consensus. Unit, currency, basis, entity, metric and compatible periods are required for deltas. Prior policy is explicitly YoY: immediately previous full year or same fiscal quarter of the previous year. Consensus must match the reporting period. An absent/incomparable consensus yields `surprise: unavailable`, with no generated beat/miss or expectation statement. Zero prior permits an absolute delta, never a percentage.
- **Cash conversion:** explicitly referenced actual operating cash flow and net income, both monetary and dimensionally comparable. Missing/mismatched facts or zero NI yield unavailable/incomparable with reasons; no inferred inputs.
- **Operating:** explicit volume/price/mix/other contributions, expected keys and caller tolerance (0–10%, sample 0.1%). These are additive contributions in the reported total's unit, not raw volumes/prices. Missing drivers yield no computed total; mismatches cannot reconcile; the residual remains visible. No balancing plug, causal inference, trading action or recommendation.
- **Claims versus inferences:** separate sourced caller-authored collections and classifications. Neither is promoted to a verified fact or automatically generated.

F0's immutable metadata contract requires one currency/unit/as-of summary for successful finance artifacts. F4 explicitly scopes this to `contextFactId`, the first complete monetary fact; individual facts retain their own authoritative dimensions, and mixed currencies produce a visible gap with no FX conversion/aggregation. If no complete monetary context exists (including a wholly nonmonetary dataset), the preview remains usable and saving retains a **failed run with blocked trial outcome**, visible gaps and feedback support. Successful export/replay requires completing metadata and saving a new run. This preserves F0 without inventing a currency or changing its schema. The F0 database replay RPC accepts only successful originals, which the adapter and UI enforce.

## Authorization and integrity

Every dedicated API authenticates and asserts the exact skill entitlement, requires the skill flag and all four F0 flags, and consumes the shared rate limiter before body parsing. Body length is checked by declared length and bounded stream reading; malformed UTF-8/JSON, unknown query/body fields and unsupported formats are rejected. No provider is fetched.

Reads, replay, exports and feedback verify owner/model/skill, pinned artifact and version tuple, retained input/output/request hashes, config/snapshot/provenance/execution hashes, source provenance, mode, outcome and recomputed artifact/summary. Only active/retired pinned releases can be opened. The legacy generic run detail/list/event paths now apply F4 skill/flag/owner checks too; they cannot bypass revocation or expose a tampered display summary. Legacy generic replay directs F4 to its dedicated workbench route, before parsing or invoking the legacy model runner. Existing non-F4 behavior is preserved.

Retries keep idempotency keys in the UI; conflicting inputs cannot overwrite a baseline. A committed write followed by response loss is recovered using the same owner/model/key. Save and event failures are surfaced as failures; no export artifact is delivered before the event write succeeds.

## Gates for later artifact verification

Flags default false in `.env.example`:

- `FINANCE_DATA_SEARCH_ENABLED`
- `FINANCE_EARNINGS_INTERPRETATION_ENABLED`
- `FINANCE_OPERATING_ANALYSIS_ENABLED`

Each additionally requires `RUN_PERSISTENCE_ENABLED`, `RUN_HISTORY_ENABLED`, `RUN_REPLAY_ENABLED`, `FINANCE_TRIAL_EVENTS_ENABLED`, and its exact Skill grant. Migration 0024 seeds release identities only, not grants. Rollback is disabling the relevant flag, preserving immutable run/event history.

## Verification

All commands used Node **22.23.1** from `/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin`. Dependencies were installed from the existing npm cache after network installation failed; no package manifests or lockfiles changed. `OSSTACK_ITERATION_FEEDBACK_FILE` was unset.

| Check | Result |
| --- | --- |
| F4 tests | 100 passed across 9 files; upstream, numeric, schema, API, lifecycle, artifact, page/card and DOM interaction coverage |
| Portal full tests | 1,792 passed, 1 existing cloud integration skip; 178 passing files, including F0–F3 and existing 23-app regression suites |
| Portal lint | Passed, 0 errors / 191 existing warnings; no F4 warnings |
| Portal default build | Attempted; existing Google Font downloads denied by this environment |
| Portal diagnostic webpack build | Passed compilation, TypeScript and route generation using temporary offline font responses |
| Backend build | Passed |
| Backend full tests | Attempted; existing loopback suites failed with `listen EPERM`; stalled run was stopped |
| Backend excluding two existing socket suites | 516 passed, 10 existing integration skips; 60 passing files |
| Offline Chromium verification | Attempted; Chromium process launch denied by sandbox Mach-port permissions; no screenshot or visual result claimed |
| Migration 0001–0023 byte equality / git diff check | Passed |

Portal logs: `/tmp/f4-portal-tests-final.log`, `/tmp/f4-lint-final.log`, `/tmp/f4-portal-build.log`, `/tmp/f4-portal-webpack-final.log`. Backend logs: `/tmp/f4-backend-build.log`, `/tmp/f4-backend-tests.log`, `/tmp/f4-backend-reduced.log`. Browser attempt: `/tmp/f4-browser.log`.

The diagnostic build used `NEXT_FONT_GOOGLE_MOCKED_RESPONSES=/tmp/f4-font-responses.cjs npm run build -- --webpack`, the same temporary test-hook approach used for F3. This is compile/route evidence, not a clean default cloud-build or font-layout claim. The hook is outside the working-tree deliverable and is not a runtime dependency.

The reduced backend command was `npm test -- --exclude tests/production-refusal.e2e.test.ts --exclude tests/rm2-shadow-smoke.test.ts`. No test was changed/skipped to hide failures. The offline browser script is retained at `portal-v2/tests/financial-facts/browser.verify.mjs`; it bundles the real component, mocks only persistence HTTP responses, blocks network, and checks query/filter editing, mode switching, sample/save/export gating, feedback, changed-driver preview and four viewport widths without an application server. Browser execution remains for an environment that permits Chromium launch.

Route/owner tests use ordinary synthetic A/B identities and the existing RunStore port in memory. They do not claim live PostgreSQL RLS/migration acceptance. No cloud database, provider, secrets, production data, production deployment or desktop service was used. Osstack artifact verification should run the ordinary network-enabled build, the two existing socket suites, Chromium verification and authorized database migration/RLS checks before release.
