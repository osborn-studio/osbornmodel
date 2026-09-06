# Finance playground F0–F6 final cross-phase closure audit

Original audit: 2026-09-06 UTC (2026-09-05 PDT), task `task_4e799e46`. Requested branch `codex/cloud-independent-playground` and that osstack-managed worktree both started at `f213f4b0e3c48e13635fb1bd3665733a3ad16b50`. Worktree branch: `osstack/loop/loop_f02230f9-0f8f-4d80-824b-49acceb07823/task_4e799e46-e29de6a2`. Initial worktree was clean. `OSSTACK_ITERATION_FEEDBACK_FILE` was unset.

Reconciliation: task `task_7e40178c`, 2026-09-06 UTC (2026-09-05 PDT). Requested branch `codex/cloud-independent-playground` and reconciliation worktree `osstack/loop/loop_f02230f9-0f8f-4d80-824b-49acceb07823/task_7e40178c-5d33656a` both started clean at `b2ecbe08fa0f06a857c104ea4146dfbd851aa4b0`, containing the accepted prior closure changes. `OSSTACK_ITERATION_FEEDBACK_FILE` is unset in this reconciliation. Only this handoff is updated.

**Disposition:** application-code closure is accepted by the authoritative post-change osstack-host verifier: clean installs, portal lint, the **normal Next production build**, full portal tests, backend build and the **unchanged full backend suite** passed together with exit code **0**. The prior task was accepted by Fable 5.1 (as reported in the reconciliation request); the inspected osstack record identifies the verifier adapter as `claude-cli`, reports zero verification issues, and passes both command and artifact evaluations. The original handoff preceded that outer verifier, so its sandbox build/socket failures were not the final acceptance status. The fresh sandbox attempts below reproduce those environment limits without superseding the host pass. Dependency advisory checks and real-browser QA remain unverified; no live database acceptance or production rollout is claimed. Leave this documentation change uncommitted for osstack artifact verification and merge.

## Blocking findings repaired

1. Generic `/api/runs`, `/api/runs/[runId]`, and replay routes protected F4–F6 but let F1–F3 fall through to legacy behavior. A shared exhaustive finance dispatcher now recognizes either model or skill identity, requires the matching pair and owner (including administrators), rechecks the exact current skill grant and all flags, and verifies retained artifacts. Generic replay refuses before parsing a body or acquiring a generic model runner and directs users to the dedicated finance workbench. Generic model filters now recognize all ten finance model IDs.
2. Frozen F1–F3 kernels had incomplete retained-envelope checks outside their own execution paths, and F1/F2 lists trusted display summaries. New **host** validation checks their complete deterministic result, normalized input, request/input/output/config/snapshot/provenance/execution hashes, source references, trial mode/data, version tuple, pinned release and immutable display summary. Draft/blocked release states fail closed. F4–F6 retain their complete existing validators. These checks also apply at the real generic event-store composition boundary and F1–F3 dedicated reads/exports/replays. No vendored kernel or release digest was rewritten.
3. F1 accepted caller-modified inputs labeled as a synthetic sample. The HTTP boundary now requires the exact fixed fixture before acquiring the run store. F1–F3 queries and the F6 host query adapter reject unknown, repeated or conflicting selectors. Invalid queries remain authenticated and rate limited. Generic history query fields are also strict.
4. Finance catalog destinations did not consistently point to actual input panels, and `/finance` contained duplicate `company` IDs. All ten capability links now use one route mapping and reach unique real input-panel anchors. Exact 23-app baseline destinations remain unchanged. Finance panels visibly require human review/confirmation; F6 retains its explicit thesis/monitor draft restrictions.
5. Production Supabase, embedding, backend LLM and PostgreSQL configuration could accept a desktop or tunnel endpoint. Production/preview portal Supabase now requires an HTTPS managed `*.supabase.co` origin, without credentials, path, query or custom port. A privileged `sb_secret_`/service-role JWT cannot serve as the public key. Optional production embedding is limited to `https://api.openai.com/v1`; unsupported configuration returns the existing FTS-only fallback before sending data or keys. Backend production LLM endpoints are limited to documented Anthropic/OpenAI/DeepSeek endpoints, and PostgreSQL to managed Supabase database/pooler hosts on 5432/6543. Provider requests reject redirects. The existing fixed production research origin remains `https://research-api.osbornmodel.com`.

Tests were not disabled or weakened. Existing route expectations were updated to the repaired exact anchors, and F1–F3 memory fixtures now map all hashes actually returned by the production history store. The migration test’s outdated descriptive text was corrected without changing any frozen hash.

## Exact ten-skill acceptance matrix

All rows remain **PASS in inspected implementation and hermetic tests**, with the authoritative host verification and remaining evidence limits distinguished below. “Own” means authenticated owner-only immutable history/detail, exact current skill authorization, fail-closed flags, verified saved artifacts, idempotent saves and response-loss recovery, dedicated replay/refresh, export events and persisted feedback evidence. No row enables a live provider. Every flag requires literal `true`, plus all four shared flags: `RUN_PERSISTENCE_ENABLED`, `RUN_HISTORY_ENABLED`, `RUN_REPLAY_ENABLED`, `FINANCE_TRIAL_EVENTS_ENABLED`.

| Exact skill entitlement | Workbench / actual input route | Exact flag | API `/api/finance/…` | Modes / request bound | Retained run / artifact / feedback |
|---|---|---|---|---|---|
| `equity.trading-comps` | Valuation & transactions · `/valuation-workbench#trading-comps` | `FINANCE_TRADING_COMPS_ENABLED` | `trading-comps` | Fixed synthetic; uploaded JSON/CSV; 128 KiB, ≤100 peers | Own; replay + refresh; JSON/CSV; generic persisted feedback |
| `research.company-onepager` | Company research · `/finance#company-onepager` | `FINANCE_COMPANY_ONEPAGER_ENABLED` | `company-onepager` | Fixed synthetic; structured JSON; 32 KiB | Own; replay + refresh; JSON/escaped HTML; persisted feedback; verified optional owner scalar references |
| `finance.three-statement-forecast` | Statements & forecasts · `/finance#three-statement` | `FINANCE_THREE_STATEMENT_ENABLED` | `three-statement` | Fixed synthetic; structured JSON; 32 KiB, ≤10 forecast periods | Own; replay + refresh; JSON/escaped HTML; persisted feedback; failed statement checks block successful export |
| `finance.data-search` | Shared financial data · `/finance#financial-facts` | `FINANCE_DATA_SEARCH_ENABLED` | `data-search` | Fixed synthetic; structured JSON; 64 KiB, ≤128 facts | Own; replay + refresh; JSON/escaped HTML; persisted feedback; searches only supplied facts |
| `finance.earnings-interpretation` | Statements & forecasts · `/finance#financial-facts` | `FINANCE_EARNINGS_INTERPRETATION_ENABLED` | `earnings-interpretation` | Fixed synthetic; structured JSON; 64 KiB, ≤32 metric comparisons | Own; replay + refresh; JSON/escaped HTML; persisted feedback; missing consensus remains unavailable |
| `finance.operating-analysis` | Statements & forecasts · `/finance#financial-facts` | `FINANCE_OPERATING_ANALYSIS_ENABLED` | `operating-analysis` | Fixed synthetic; structured JSON; 64 KiB, ≤32 drivers | Own; replay + refresh; JSON/escaped HTML; persisted feedback; supplied contributions, no inferred causality |
| `equity.transaction-comps` | Valuation & transactions · `/finance#portfolio-review` | `FINANCE_TRANSACTION_COMPS_ENABLED` | `transaction-comps` | Fixed synthetic; bounded structured JSON; 64 KiB | Own; replay + refresh; JSON/CSV/escaped HTML; persisted feedback; no implicit FX or stake gross-up |
| `finance.portfolio-diagnosis` | Portfolio & review · `/finance#portfolio-review` | `FINANCE_PORTFOLIO_DIAGNOSIS_ENABLED` | `portfolio-diagnosis` | Fixed synthetic; bounded structured JSON; 64 KiB | Own; replay + refresh; JSON/CSV/escaped HTML; persisted feedback; separate currency buckets, no account connection |
| `finance.investment-review` | Portfolio & review · `/finance#portfolio-review` | `FINANCE_INVESTMENT_REVIEW_ENABLED` | `investment-review` | Fixed synthetic; bounded structured JSON; 64 KiB | Own; replay + refresh; JSON/CSV/escaped HTML; persisted feedback; separate retained review, original decision unchanged |
| `research.company-update` | Company research · `/finance#company-update` | `FINANCE_COMPANY_UPDATE_ENABLED` | `company-update` | Synthetic two-step demo; bounded JSON/current snapshot; 64 KiB, ≤64 metrics, ≤32 lineage depth | Own; baseline selection + refresh + exact replay; JSON/escaped HTML; persisted feedback; server-resolved immutable baseline |

The five navigation groups are exactly four workbenches (`statements`, `valuation`, `portfolio`, `company`) and one shared financial-data tool (`data`). Shared panels retain separate per-skill selectors and permissions. F6’s synthetic helper additionally requires the exact onepager grant and flag; ordinary update/upload/replay only requires the update grant. Its two immutable writes are deliberately not one transaction: a successfully saved demo baseline remains available if the update fails, and stable keys recover either lost response.

All ten are deterministic drafts or arithmetic over supplied facts. None calls a live provider, places a trade, changes a thesis/decision, creates a monitor, sends an external notification or generates an investment recommendation. Source locators are inert escaped text. JSON/HTML/CSV exports derive from retained runs, with immutable result hashes and export-event evidence; HTML is escaped and sandboxed. Export-event success is evidence of server preparation, not proof the user downloaded a file. F1 CSV cells retain formula-injection escaping. Feedback failures remain visible.

## 23-application regression evidence

`tests/finance-closure/navigation.test.tsx` compares the exact following mapping against an independent literal baseline from F0 commit `53041847ff816b562444a915aa4ff7460bfa77d9`, and checks identical `APP_RUNTIME` IDs. Existing F0 parity tests verify every route file. The full portal suite exercises the original valuation, model, Buffett workflow, research proxies, dashboards and article-quality contracts.

| Original app ID | Preserved route |
|---|---|
| `equity.auditable-valuation-workbench` | `/valuation-workbench` |
| `investment.buffett-system-flow` | `/playground/buffett-system-flow` |
| `equity.cxmt-double-band` | `/models/cxmt-double-band` |
| `re.mixeduse-dev-underwriting` | `/models/msm` |
| `re.income-hold-underwriting` | `/models/income-hold` |
| `re.logistics-dev-underwriting` | `/models/logistics-dev-core` |
| `re.datacenter-idc-underwriting` | `/models/dc-idc` |
| `equity.blth-dcf` | `/models/blth-dcf` |
| `equity.valuation-model-core` | `/models/valuation-model-core` |
| `equity.generic-dcf` | `/dcf` |
| `research.company-diligence` | `/diligence` |
| `research.ic-memo` | `/research/ic-memo` |
| `research.industry-chain-diligence` | `/research/industry-chain` |
| `research.investor-lp-tracking` | `/research/investor-tracking` |
| `research.ma-scan` | `/research/ma-scan` |
| `research.pe-portfolio` | `/research/pe-portfolio` |
| `deck.project-pitch` | `/pitch` |
| `dashboard.market-tracking` | `/dashboard/market` |
| `dashboard.asset-operations` | `/dashboard/operations` |
| `signals.group-effect-ledger` | `/signals/group-effect` |
| `ecommerce.review-analyzer` | `/review-analyzer` |
| `content.article-quality-analyzer` | `/article-quality` |
| `re.dc-platform-model` | `/dc-platform` |

This is route/card/behavioral regression evidence, not 23 live production smoke tests. The original research apps may use their existing cloud providers; that does not enable a provider in the ten finance adapters.

## Migration and vendored-source integrity

All **26** migration files match their frozen SHA-256 values. Independent `git show` raw-byte comparison confirms 0001–0020 match the F0 baseline above. Migrations 0021–0026 only add finance release rows, guarded release identities and finance insert-time binding triggers; no original app grant or release is replaced. No SQL file changed in this audit. Existing immutable run/event storage, owner RLS and server-only write boundaries remain intact. SQL was reviewed and statically tested, not applied to a database.

All six kernels pin source commit `49c72dd654204251a38de06cdd85e84dde2b287d`. Provenance paths are acquisition evidence only. The source Git commit object was read directly, and all documented source-blob hashes and six exact MIT notices were rechecked. SHA-256 uses ordered `filename + NUL + raw bytes + NUL`. All 42 manifest-listed files match; 106 extracted TypeScript declarations match the corresponding Git source declaration text. F6 additionally matches the exact upstream prefix before `ComparisonStatus`. Existing extracted test vectors and independent golden arithmetic tests pass in the full suite.

| Kernel | Pinned manifest digest |
|---|---|
| Trading comps | `sha256:f64904c2ef45ea30de725036570408f82c538445395c92222dc00f5a1c3a503c` |
| Company onepager | `sha256:c5d55c9b057a99f10a66de592c2044f227c79e1338f569456a886fb13d768c25` |
| Three statement | `sha256:e86d76204402486c4646e36c4d977fdab3a303e553e397406c5f34dbe9834c70` |
| Financial facts | `sha256:b0fd87e88956228f77d2d1e6498fc7d107ffb07e69890665166712cfc254769a` |
| Portfolio/review | `sha256:3683c7613d4424926ba7be736e6e9596f18f9232e3b9f52ba6c8ed5dd16e109f` |
| Company update | `sha256:d335da87f5675bb22f3ce4528f22a0a8e512d57eefaa595eb5333d065b81a12c` |

Production source scans found no desktop/tunnel origin, process runner or filesystem skill-source dependency in portal request paths or finance code. Remaining backend `node:fs` reads load the packaged runtime manifest, managed-container CA and bridge-expiry operational metadata; none loads a developer skill repository. Loopback handling in the PostgreSQL utility is development-only; production configuration now refuses it before pool construction. Finance kernels contain no fetch or arbitrary runner. Browser Supabase receives only the public key; service-role/backend/provider keys stay in server composition.

## Verification chronology and results

### Authoritative post-change osstack-host acceptance

The local osstack state at `/Volumes/AIMATE_WORK/Developer/CodeX/OsbornModel/cloud-independent-worktree/LOOP-STATE.json`, `completed_tasks[task_id=task_4e799e46]`, records `outcome: success`, `verify_issue_count: 0`, `verify_commands[0].exit_code: 0`, and `duration_ms: 48804`. Both required evaluations pass: `verify-command-1` and `verify-artifact` (52 changed files). The recorded accepted `worktree_commit` is `b2ecbe08fa0f06a857c104ea4146dfbd851aa4b0`. A task-specific snapshot of that record is retained with the reconciliation logs below. The older release proof's `verify-results.json` references a different task (`task_0b0140cb`), so it is not used as evidence for this closure task.

The exact recorded command is:

```sh
cd portal-v2 && PATH=/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin:$PATH npm ci --cache /private/tmp/osstack-finance-npm-cache && PATH=/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin:$PATH npm run lint && PATH=/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin:$PATH npm run build && PATH=/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin:$PATH npm test && cd ../research-backend && PATH=/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin:$PATH npm ci --cache /private/tmp/osstack-finance-backend-npm-cache && PATH=/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin:$PATH npm run build && PATH=/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin:$PATH npm test
```

Because this chain uses `&&` and exits 0, both clean installs, portal lint, the normal Next/Turbopack build, the full portal suite, backend build and the full socket-dependent backend suite all passed on the osstack host. It uses no offline-font mock, webpack substitution or test exclusions. The stored command summary does not preserve Vitest totals; no host test count is inferred from the exit code. Exact freshly observed totals are reported separately below. This host command did not include npm audits or browser verification.

### Fresh Node 22.23.1 sandbox rerun

Commands were run individually so the sandbox build failure did not prevent the full test suites or audits from being attempted. Every npm command used:

```sh
export PATH=/Volumes/AIMATE_WORK/osborn-runtime/node-v22.23.1-darwin-arm64/bin:$PATH
node --version # v22.23.1
```

Rerun interval: **2026-09-06 01:32:36–01:36:16 UTC**, against the accepted `b2ecbe08` application bytes.

| Command / verification | Fresh sandbox result |
|---|---|
| `npm --prefix portal-v2 ci` | Exit 0; clean install, **453 packages**. |
| `npm --prefix portal-v2 run lint` | Exit 0; **0 errors, 191 existing warnings**. |
| `npm --prefix portal-v2 run build` | Exit 1; normal Next 16.2.12/Turbopack attempted without overrides; Google Fonts connection failures for Fraunces, IBM Plex Mono and IBM Plex Sans. **Sandbox limitation; the same normal build passed in the authoritative host chain above.** |
| `npm --prefix portal-v2 test` | Exit 0; **2,276 passed, 1 existing conditional cloud skip; 205 passing files, 1 skipped file (2,277 tests / 206 files total).** This remains 287 additional closure cases over the 1,989-pass baseline. |
| `npm --prefix research-backend ci` | Exit 0; clean install, **111 packages**, native SQLite usable under the pinned ABI. |
| `npm --prefix research-backend run build` | Exit 0 (`tsc --noEmit`). |
| `npm --prefix research-backend test` | Exit 1; **531 passed, 10 existing conditional skips, 13 failed; 61 passing files, 3 skipped files, 2 failing files (554 tests / 66 files total); 10 unhandled socket errors.** Failures are confined to `tests/rm2-shadow-smoke.test.ts` and `tests/production-refusal.e2e.test.ts`: `listen EPERM` and consequent timeouts. **The unchanged full suite passed on the osstack host; these sandbox failures are not a new application blocker.** |
| `npm --prefix portal-v2 audit --json` | Exit 1; audit endpoint unreachable: `getaddrinfo ENOTFOUND registry.npmjs.org`. No advisory result or vulnerability count obtained. |
| `npm --prefix research-backend audit --json` | Exit 1; same registry DNS failure. No advisory result or vulnerability count obtained. |
| React server rendering + DOM assertions within full portal tests | PASS; all ten capability links target unique real controls and require human review; exact 23 F0 app IDs/routes and matching `APP_RUNTIME` IDs preserved. This is not browser verification. |
| Migration and vendored-source checks | PASS; all **26** frozen migration hashes; raw-byte F0 comparison for **0001–0020**; **6** manifests / **42** listed files, **6** exact MIT notices, **25** documented source-blob hash entries and **106** matching extracted declarations, including F6's exact source prefix. |
| `git diff --check`; `git diff --exit-code HEAD -- portal-v2 research-backend` | PASS; only this handoff changed. Application code, all tests, SQL, vendored sources, manifests, release digests and both lockfiles remain unchanged. |

### Earlier sandbox attempts retained as history

Before the outer host verifier, the original task observed the same 2,276-pass portal result and the same 531-pass / 13-fail / 10-skip backend result, plus Google Fonts build failures and registry DNS failures. Its separate offline-font/webpack diagnostic passed compilation, TypeScript and page generation, and its excluded-socket diagnostic reported 527 passed / 10 skipped. Those diagnostic commands were not rerun here and are not the basis for host acceptance. The original Chromium attempt failed at macOS MachPortRendezvous `bootstrap_check_in`; no browser attempt or browser pass is added by this reconciliation.

Closure tests include exact grants/revocation, shared/per-skill flags, owner/admin isolation, model/skill mismatch, forged artifacts/hashes/summaries, draft/blocked versions, rate limiting before parsing/resolution, and prevention of generic replay execution. Dedicated phase suites cover strict bounds, idempotency races, response-loss recovery, saved exports/feedback, synthetic/upload modes and F6 lineage. A separate regression writer reproduced the generic-route gaps before the fixes; final coverage uses real kernels and store-shaped fixtures with mocked auth/storage boundaries.

Fresh ephemeral evidence is under `/private/tmp/closure-reconciliation-task_7e40178c/`: `results.json` records each exact command, UTC timestamps and exit code; `portal-ci.log`, `portal-lint.log`, `portal-build.log`, `portal-tests.log`, `backend-ci.log`, `backend-build.log`, `backend-tests.log`, `portal-audit.log` and `backend-audit.log` contain complete command output. `osstack-prior-task.json` snapshots the authoritative prior task record; `integrity.log` and `source-declarations.log` record the independent byte/source checks. These local logs are not runtime dependencies.

Earlier task logs remain historical evidence at `/private/tmp/final-portal-tests-final.log`, `/private/tmp/final-normal-build.log`, `/private/tmp/final-diagnostic-build-final.log`, `/private/tmp/final-backend-tests-final.log`, `/private/tmp/final-backend-bounded-final.log`, `/private/tmp/final-portal-v2-audit.log`, `/private/tmp/final-research-backend-audit.log` and `/private/tmp/final-browser.log`. Their sandbox failures must not be substituted for the later host verifier's recorded exit 0.

## PR 66 Docker persistence CI fixture repair

Actions run **34004585066** failed because the persistence fixture inherited `NODE_ENV=production` while both LLM URLs were `http://127.0.0.1:9`; the hardened endpoint guard correctly exited 78 before readiness. The fixture now explicitly uses `NODE_ENV=test` and maps Tavily to container loopback (search precedes the LLM), preventing live provider requests. The adjacent durable-queue fixture also uses test mode for its existing local blackhole providers. Comments now distinguish the production image from the test environment.

The same digest-pinned image, non-root user, entrypoint/ABI gate, named volume/database path, readiness/bridge-expiry checks, API job persistence, graceful SIGTERM exit 0 and restart/reclaim assertions remain exercised. The entrypoint preserves the test override without a mounted secrets file. Docker's production default, application code, production guards and existing refusal assertions remain unchanged. Added tests cover production refusal versus test-mode acceptance of the exact fixture, IPv6 loopback, ngrok and unapproved endpoints.

Node **22.23.1** verification (requested runtime path): clean `npm ci` installed 111 packages; build passed; **112 focused tests passed**; **8 real-entrypoint endpoint refusals passed**, reaching the ABI gate then exiting 78 on the config guard before serving. YAML parsing, all 12 shell blocks (`bash -n`), entrypoint syntax and unchanged Docker assertion checks passed. Full suite: **536 passed, 10 skipped, 13 failed** (61 passing files, 3 skipped, 2 failing), with 10 unhandled socket errors; failures are confined to `production-refusal.e2e.test.ts` and `rm2-shadow-smoke.test.ts` due to sandbox `listen EPERM`/timeouts. Docker socket access is denied. **The repaired Docker gate and full socket suite still require osstack/CI verification; no new host pass is claimed.** Logs: `/private/tmp/pr66-backend-{ci,build,tests,focused}.log` and `/private/tmp/pr66-production-endpoint-refusal.log`. Feedback-file environment variable was unset. Portal code is untouched. No commit, merge, deployment, flag change or production-data operation occurred; changes remain for osstack artifact verification and merge.

## Unresolved verification gates and non-blocking limitations

The **normal Next production build and full backend suite are closed by the authoritative post-change osstack-host pass**. Their failures in this sandbox remain reproducibility limits of this environment. Still unverified: npm dependency advisory results (both fresh attempts failed on registry DNS), real-browser QA, and a live database/RLS/trigger round trip. Production flag activation and deployment were not performed. None of these is implied by the host build/test acceptance, and no production action is requested by this handoff.

Non-blocking product limitations are unchanged: synthetic or user-supplied facts only; no independent source verification, FX conversion or automatic imputation; annual bounded forecast methodology; missing data explicitly unavailable; no causal inference from operating contributions or review windows; shared-workbench selectors; F6’s two-write demo and bounded lineage. Generic replay deliberately redirects users to dedicated finance replay behavior via a 409 response. Legacy lint warnings remain. New managed endpoint allowlists intentionally reject custom proxy domains until reviewed; optional embeddings fall back to FTS.

**No production database migration, production database validation, production flag activation, trade action, external notification, or deployment occurred in this reconciliation. No production data was modified, no browser verification is claimed, and no commit was created by this task.** The earlier application changes are already in the osstack-accepted `b2ecbe08` commit; this handoff-only reconciliation remains uncommitted in the working tree for osstack artifact verification and merge.
