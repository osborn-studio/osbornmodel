# F3 three-statement implementation and verification handoff

Date: 2026-09-05. Status: implementation complete in the working tree, not committed or deployed. This handoff implements F3 of [the executable plan](2026-09-05-finance-playground-executable-plan.md) on the completed F0–F2 runtime. No remote provider, production account/data, secret, local service, tunnel or desktop application was used to run the feature. OSSTACK_ITERATION_FEEDBACK_FILE was unset at initial and final checks.

## Source and release identity

- Exact requested repository: `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2`.
- Verified HEAD twice: `49c72dd654204251a38de06cdd85e84dde2b287d`.
- Extracted immutable Git blobs with `git show <commit>:<path>`, not working-tree files. The original contract/function blocks are unchanged. Only ThreeStatement contracts, required validation/rounding helpers, buildThreeStatementForecast, four relevant upstream tests, the exact synthetic JSON fixture and MIT notice were extracted. No Alpha or unrelated finance implementation was copied.
- Vendored release: `portal-v2/lib/finance-kernels/three-statement`, version `1.0.0`.
- Kernel/adapter digest: `sha256:e86d76204402486c4646e36c4d977fdab3a303e553e397406c5f34dbe9834c70`.
- Additive migration: `0023_finance_three_statement.sql`, SHA-256 `809eb4db6325ac70605ce15460747b39fea0e49c8f8ae5469f5b506a331586e9`.
- The manifest hashes ordered filename + NUL + raw bytes + NUL for upstream.ts, index.ts, runtime.ts, fixture.json and LICENSE. Artifact tests additionally freeze upstream extraction, fixture and MIT bytes. Source blob hashes and extraction details are in [PROVENANCE.md](../../portal-v2/lib/finance-kernels/three-statement/PROVENANCE.md).
- Prior 0001–0022 SQL bytes and their frozen hash literals are unchanged. The immutability test adds only the 0023 baseline and updates enumeration/counts.

## Delivered behavior

`finance.three-statement-forecast` is available in the 财报与预测 area of `/finance` when all gates and the skill grant allow it. The same feature predicate drives the F0 catalog/navigation card and page. The seven registered legacy numeric models and the 23-app inventory are unchanged.

The UI offers one-click exact synthetic base sample, bounded JSON file upload, a JSON editor, editable actual balances, per-period forecast drivers and scenario. Editing growth, collection/inventory/payable days, margins, taxes, depreciation, capex, payout or debt immediately recalculates the displayed tables. Invalid values remain editable and display ERROR. A scenario is an explicit label; changing it does not silently substitute assumptions. Edited sample data is saved in upload mode.

Visible results include income statement, balance sheet, cash flow, opening/closing cash bridge, retained-earnings roll-forward, independently summed assets and liabilities/equity, differences, source IDs, currency/scale, periods and scenario. Checks show literal OK/ERROR. A sandboxed saved HTML preview is distinct from the unsaved immediate preview. Dirty/unsaved inputs cannot export or replay.

The exact fixture uses USDm. The strict boundary accepts a supplied three-letter currency, optionally suffixed m or bn; these explicitly mean units, millions or billions. The original field is retained. Per-source dates are required and retained; trial asOf is the latest supplied source date, not a fetched date. No opening balance, currency, source or scenario is defaulted.

Limits and rules:

- Strict nested schemas; 32 KiB request body, measured while streaming regardless of Content-Length, with fatal UTF-8 decoding.
- 1–10 annual forecast periods, FYyyyyA actual and FYyyyyE forecasts, unique and chronological after actual.
- Every actual field is required. Initially balanced actuals; finite monetary magnitude at most 1e9 in the supplied unit, including forecast results; nonnegative opening and rolled debt.
- Nonnegative working-capital days, capped at 3650; ratios 0–1; revenue growth greater than -1 and at most 10. Registered, nonempty, unique source IDs.
- Independent audits rebuild cash flows from line items, check cash and retained earnings against opening balances, and sum both sides of the balance sheet without a plug. Absolute tolerance is 1e-9. Numerical ERROR results cannot be saved as successful runs or exported.
- Pinned model limitations remain explicit: annual 365-day convention; no interest driver, FX conversion, equity issuance or automatic financing. Negative cash is a visible funding shortfall. No live fetch, security recommendation or trade.

## API, persistence and evidence

`/api/finance/three-statement` runs on Node. Every action authenticates and checks the server-derived user's `finance.three-statement-forecast` skill permission, then all feature prerequisites. It uses the existing shared fail-closed rate counter, RunStore, owner/RLS history and trial event store.

GET supports fixed sample input, owner history and saved detail. POST strictly whitelists sample, run, replay, feedback and export. Run bodies permit only sample/upload. Sample mode must equal the pinned fixture; replay must equal the retained original input and mode. Caller-provided ownership and arbitrary execution parameters are rejected.

Durable idempotency includes normalized input, mode, version, artifact digest and replay origin, scoped by member/model/key. Conflicts return 409. Save failure returns 503 and preserves the retry key; a lost response after a successful database commit recovers the existing run through the durable key. No unsaved calculation is returned as a saved success.

Read/replay/export validate owner, model/skill identity, successful status, schema and adapter versions, retained input/output/request digests, sample provenance, normalized data metadata and recomputed deterministic full result (including display summary and escaped HTML). A rehashed forged artifact is still rejected. Baselines are immutable; replay appends a new run and records identical/drifted evidence.

Exports allow HTML/JSON only, from a validated owner-scoped successful run. They append a trusted export event before returning the attachment; event persistence failure prevents delivery. HTML escapes caller text, has no active source links, embeds a restrictive CSP, and is served with sandbox/CSP, nosniff, attachment and private/no-store headers. JSON includes retained input, output and trial metadata. The shared F0 event path recognizes and revalidates F3 and rejects CSV for this skill. Feedback also appends evidence without modifying the baseline. No XLSX/PDF/live exporter was added.

Migration 0023 seeds only the F3 model version, checks the pinned release identity, and binds trial member, skill, key, digest, outcome and database-generated run UUID atomically on insert. Existing store RPCs, owner RLS and append-only event storage remain in use. The migration has not been applied to a live database in this task.

## Independent numerical evidence

[Golden documentation](../../portal-v2/lib/finance-kernels/three-statement/GOLDEN.md) links the frozen `base.v1.json` and `bear.v1.json` vectors. The separate Python standard-library Fraction reference never imports or executes the application kernel. Tests compare every numerical income/balance/cash-flow line for all three years against frozen literals at 1e-9 absolute tolerance. The reference itself asserts exact rational balance-sheet equality.

Base retains the exact source fixture. Bear uses -15% annual growth, lower margins, 120-day collections, higher inventory days, slower cash realization and debt increases. It includes losses and zero dividends. Additional tests cover ten periods of stable growth, individual driver effects, source/currency/opening gaps, invalid assumptions, cumulative negative debt, cash/earnings roll-forwards and deliberate line-item corruption detecting ERROR.

## Verification performed

All Node commands used `/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin` at the front of PATH; `node --version` returned v22.23.1. Both packages were restored with `npm ci --offline --no-audit --no-fund`; no package or lockfile changes were needed.

| Check | Result |
| --- | --- |
| F3 tests + migration byte immutability | 73 passed across 8 files (70 F3 tests + 3 migration tests) |
| Portal full `npm test` | 1,692 passed, 1 existing cloud integration skip; 169 passing test files |
| Portal `npm run lint` | Passed: 0 errors, 191 existing warnings; no F3 warnings |
| Portal default `npm run build` | Attempted; blocked by sandbox Google Fonts downloads (Fraunces, IBM Plex Sans/Mono) |
| Portal diagnostic `npm run build -- --webpack` | Passed compilation, TypeScript and route generation with a temporary font-response test hook; includes `/api/finance/three-statement` and `/finance` |
| Backend `npm run build` | Passed |
| Backend full `npm test` | Attempted; loopback suites hit `listen EPERM 127.0.0.1`; stopped when the remaining loopback suite stalled |
| Backend excluding two existing loopback suites | 516 passed, 10 existing integration skips; 60 passing files |
| `git diff --check` | Passed |
| Existing SQL migrations | All 0001–0022 frozen byte hashes passed unchanged |

The final diagnostic build used `NEXT_FONT_GOOGLE_MOCKED_RESPONSES=/tmp/f3-font-responses.cjs` (a temporary Next test hook returning local-font CSS, no font download). This is compile/route evidence, not visual font acceptance or a clean default cloud-build claim. It is not committed or used by the application. Full logs remain under `/tmp/f3-portal-{tests,lint}-final.log`, `/tmp/f3-portal-webpack-final.log`, `/tmp/f3-portal-build.log`, `/tmp/f3-backend-{build,tests,reduced}.log` for this workspace session.

The reduced backend command was:

```sh
npm test -- --exclude tests/production-refusal.e2e.test.ts --exclude tests/rm2-shadow-smoke.test.ts
```

UI interaction tests use React StrictMode and jsdom without a service: one-click submit, no mount submission, immediate driver recalculation, invalid-value recovery, JSON upload/limits, save failures, stable retry keys and dirty-export gating. Route tests use two ordinary synthetic identities with an in-memory implementation of the existing RunStore port. They cover history/refresh/replay/HTML+JSON exports, conflicts, failed saves/events, artifact corruption, A/B isolation, feature flags, permissions, byte limits and page/card parity. The complete suite also exercises all F0–F2 and existing app regressions.

No browser screenshot, live cloud PostgreSQL migration/RLS exercise, deployment, external provider execution or production-data acceptance is claimed. These environment-dependent checks remain for the authorized osstack artifact/merge workflow; default-build font downloads and the two loopback test suites must run in an environment that permits them.

## Activation and rollback handoff

Keep F3 closed until migration/artifact verification is accepted. Required flags are `FINANCE_THREE_STATEMENT_ENABLED=true`, `RUN_PERSISTENCE_ENABLED=true`, `RUN_HISTORY_ENABLED=true`, `RUN_REPLAY_ENABLED=true`, and `FINANCE_TRIAL_EVENTS_ENABLED=true`, plus an explicit skill allow grant with no overriding deny. No flags or grants were changed in a cloud environment.

Rollback is to disable `FINANCE_THREE_STATEMENT_ENABLED`; retain migration/version history, baselines and event evidence. Do not rewrite older migrations or substitute a desktop runtime. Changes are left uncommitted for osstack artifact verification and merge.
