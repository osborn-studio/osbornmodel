# F2 company one-pager implementation and verification handoff

Date: 2026-09-05. Implemented on completed F0/F1. Working-tree changes only; no commit, deployment, production configuration change or database migration execution.

## Delivered behavior

The existing /finance workbench exposes research.company-onepager through its company research area. The server page uses the existing Skill grant resolver; all dedicated API operations authenticate and assert the same Skill permission. Catalog, navigation and page share the fail-closed feature predicate.

Members can run the fixed synthetic sample in one click, edit entity/ticker/as-of/currency/audience and metric values, or edit the complete structured JSON facts and source register. Editing does not overwrite a saved baseline. Only a successful durable save produces the preview and exportable artifact. History is loaded from the owner-scoped server store after mounting and can reopen a saved baseline after refresh. Replays create a new retained run and compare deterministic output hashes.

The deterministic HTML template includes entity, ticker, as-of, audience, currency, sourced summary, key metrics, optional valuation, catalysts, risks, questions, gaps, footnotes, draft status and trade_action=none. Missing valuation remains unavailable. Every observation and narrative row has a visible input pointer, including narrative containing numbers. Each observation retains unit, period, basis, as-of and source IDs. Strict source registration rejects empty, missing and unknown sources.

Optional observation.reference accepts only runId, outputHash and a scalar /outputs/<field> path from an owner-scoped retained Model run. Before use, the server checks owner, successful status, blocked-version status, original input/output hashes, claimed output hash, path existence and exact value equality. These checks also apply when reopening/exporting a derived brief. Reference unit/basis/entity descriptions remain user assertions, not independently verified facts. No URL is fetched.

HTML text is escaped, with static CSS and a restrictive CSP. The preview iframe has an empty sandbox; HTML downloads have attachment, nosniff and sandbox CSP headers. JSON and HTML are the only exports. Export and feedback events append through the F0 event service under the same run ID. The generic event endpoint also checks the F2 flag/Skill grant, and validates retained F2 artifacts.

## Source and release identity

Exact extraction repository:
 /Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2

Verified clean HEAD:
 49c72dd654204251a38de06cdd85e84dde2b287d

All extraction reads used git show at that commit. The vendored module is portal-v2/lib/finance-kernels/company-onepager. It contains only the company content contract and its validators, required SourcedObservation/SourcedNote types, unchanged company fixture and MIT notice, plus the Model adapter and deterministic runtime. Four company tests were extracted with adapted imports. Industry logic, update logic, Alpha application, document generators and provider clients were not copied.

PROVENANCE.md records upstream blob hashes and extraction boundaries. manifest.json pins the ordered module file bytes:
 sha256:c5d55c9b057a99f10a66de592c2044f227c79e1338f569456a886fb13d768c25

Model ID: finance-company-onepager. Skill/adapter/input/output version: 1.0.0.
No local source path, external provider, secret, desktop library or arbitrary runner is required at build/runtime. No new dependency or lockfile change.

## Persistence and boundaries

Reuses SupabaseRunStore, SupabaseRunHistoryStore, record_model_run/record_model_replay, F0 financeTrial and trial_run_events. Sources, normalized input, output, immutable template HTML, version tuple, timing, mode, replay lineage and digests are retained in the existing owner-scoped records.

Migration 0022_finance_company_onepager.sql adds the pinned model version and a before-insert trigger binding the F0 envelope to the database-generated run UUID/member/key. All 0001–0021 migration bytes and frozen hashes remain unchanged. The existing migration integrity test adds only the new filename/hash.

Requests have strict discriminated schemas, streamed 32 KiB body limits even without Content-Length, row/field limits, total content and conservative line budgets, real calendar dates, and shared atomic server rate limits. Rate-limit service failure closes the endpoint. Persistence failure returns an error without a preview/export. Retry keys are retained by the UI; conflicting input/mode/replay lineage returns 409. Retained artifacts require the pinned version/digest, input/output hashes and exact deterministic template output.

## Verification

All commands used Node 22.23.1 from:
 /Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin

- Lockfile installs completed for both projects.
- Portal full tests: 1622 passed, 1 existing skipped; 162 test files passed. Includes 29 F2 tests and all F0/F1/23-app regressions.
- F2 coverage: synthetic and edited inputs; missing valuation; entity/date/source validation; per-number locators; HTML escaping; page/content/body limits; schema/mode restrictions; idempotency conflict and retry; artifact/version/hash mismatch; A/B ownership and referenced-run denial; failed persistence; history/replay/export/feedback; immutable baseline; feature/catalog/page/card parity; StrictMode UI; release digest and migration integrity.
- Portal lint: zero errors, 191 existing warnings; no F2 warnings.
- TypeScript: passed.
- Standard npm run build: blocked by existing next/font downloads for Fraunces, IBM Plex Sans and IBM Plex Mono in the restricted environment.
- Diagnostic npm run build -- --webpack with temporary NEXT_FONT_GOOGLE_MOCKED_RESPONSES: passed compilation, TypeScript and route generation, including /api/finance/company-onepager. Mocks are in /tmp/f2-font-responses.cjs, outside the repository, and are not production font assets.
- Research-backend build: passed.
- Research-backend full tests: 520 passed, 10 skipped, 13 failed in production-refusal.e2e.test.ts and rm2-shadow-smoke.test.ts due to sandbox listen EPERM and resulting timeouts, matching F1's documented restriction.
- Backend practical run excluding those two files: 516 passed, 10 skipped. No backend code changed.
- git diff --check: passed.
- OSSTACK_ITERATION_FEEDBACK_FILE was unset; no feedback file was available.

Browser visual QA is not claimed. The offline Playwright verifier could not launch Chromium because the sandbox denied its Mach port. The browser connector rejected opening the local HTML under its URL policy; no workaround was attempted. tests/company-onepager/layout.verify.ts retains an offline, network-aborting sample/user layout verifier for an allowed environment. The template has conservative line-budget validation, but actual visual/pagination acceptance remains a follow-up verification requirement.

## Enablement and remaining acceptance

Default is closed. After applying migrations through 0022 in an authorized cloud environment and validating ordinary synthetic A/B accounts, set all five exact-string flags to true:

- FINANCE_COMPANY_ONEPAGER_ENABLED
- RUN_PERSISTENCE_ENABLED
- RUN_HISTORY_ENABLED
- RUN_REPLAY_ENABLED
- FINANCE_TRIAL_EVENTS_ENABLED

Grant research.company-onepager through existing access management; this migration seeds no grants. Roll back by disabling FINANCE_COMPANY_ONEPAGER_ENABLED while retaining historical runs and migrations.

Still to verify outside this sandbox: clean remote CI with real font availability, real cloud SQL/RLS and persistence, and browser layout checks. Cloud acceptance should exercise sample/user save, refresh/reopen, replay, HTML/JSON export, feedback, reference hash tampering and A/B denial before enabling the flag. No cloud acceptance, live data, PDF/DOCX generation or production rollout is claimed.
