# Finance Lab v2 — execution ledger

User requested real Stitch GUI/flow redesign, usable manual tests for the first ten and remaining nineteen Kuku-derived financial skills, GPT-6 + Claude Fable 5.1 adversarial rebuilding, cloud-only production execution, and later OsbornHub upgrade integration. This ledger is progress, not a completion claim.

## Current release update — 2026-09-06

PR #67 was approved and merged at `21a6fccddcedc156cc897a285961dcd93b8c0f68`. Both `https://www.osbornmodel.com` and `https://osbornmodel.com` now resolve to `dpl_4pybTLneYgA5VqVTL9sxHH3M6Vyi`, promoted at 08:30:45 UTC. Its application tree matches the fully browser-tested fifteen-capability release. Merged-main CI passed; current login/domain/ready checks passed. No backend restart, new migration or new member grant occurred in this promotion. Rollback is `dpl_D2AtZiTesSxvLcUgngzPfo7sE3F1`; research remains disabled.

The follow-up branch is `codex/finance-research14-cloud`. Candidate backend `602f41e` isolates financial JSON model pairs from existing applications, adds transport cancellation/identity/usage validation, and keeps the new pair disabled unless explicitly configured. Both existing credentials returned valid real model responses; a new key is not currently required. The fourteen research capabilities are **not complete or production-enabled**. Complete transport is distinct from financial acceptance: current probes found a source-basis mismatch, undeclared citation, invalid growth falsifier and a long-response timeout.

Candidate engineering gates: backend689 passed/10 existing skips; portal2576 passed/3 existing skips; typecheck, build, exact source snapshot, dependency audit and secret scan passed; lint0 errors/191 warnings; PostgreSQL17 rehearsal392 assertions passed (unchanged pgvector0004 explicitly excluded). Only never-applied `0028` is repinned after read-only verification of zero production research versions; released migrations0001–0027 are unchanged. See [model-pair decision and activation gates](../decisions/ADR-001-finance-only-cloud-model-pair.md). Historical snapshots below remain evidence of their own dates, not claims that PR67 is still unmerged.

## Boundaries

- Preserve existing production f99d37b and frozen v1 kernels/migrations/history.
- No new broker accounts, paid data subscriptions, notifications, trades or workstation backend dependencies. Supplied-source analytics is the minimum; live data and recurring operation have separate gates.
- An upgraded document package is not an implemented skill. A successful synthetic fixture is not evidence of live data coverage or analytical usefulness.
- Existing member exclusions, especially sdp1995, remain unchanged. Release-scoped member grants are recorded below; candidate packaging alone does not authorize grants.

## Delivery sequence and current state

| Gate | Work | Status |
| --- | --- | --- |
| A | Real Stitch design and first-ten single-workspace GUI, editable inputs, readable results, saved-run tests | Deployed 2026-09-06T05:31:29Z; direct candidate and production custom-domain browser10/10 sample+edit checks passed |
| B | 29 distinct candidate skill contracts and executable evaluation specifications for later Hub promotion | Complete candidate bundle in catalog draft PR25, commit b6798d4:116 preserved cases;91 deterministic assertions/rejections passed,25 structure/provenance-only;21 mutation checks and29 skill validations passed. No Hub production promotion or semantic all29 acceptance |
| C | Five remaining supplied-data kernels: DCF, sensitivity, OHLC analytics, macro vintages, monitor simulation | Deployed and verified: candidate5/5 and final custom-domain5/5 passed sample+meaningful edit, owner read, replay, immutable export, persisted feedback, saved deep links and skill browsing events. Final first10 regression also passed,15/15 enabled capabilities verified |
| D | Fourteen remaining report/analysis capabilities: evidence-aware cloud model generation and independent review | Implemented candidate engine/queue/retention/forms, but real primary/verifier semantic and contract benchmark failed. Remain disabled; no0028 or backend/provider change. See FINAL_BENCHMARK |
| E | Integrated routes/permissions/version registration, browser/cloud acceptance, review, deploy, Hub integration | Unified29 UI, exact19 history/access and per-skill privacy-minimized browsing telemetry implemented.0027 applied;35 exact new5 grants added to7 existing human members;0028 not applied. Research flag false. Model PR67 merged and deployed; Hub PR25 remains draft |

Active model worktree: finance-lab-worktree, branch codex/finance-research14-cloud, base merged PR67 at21a6fcc.
Candidate Hub worktree: finance29-catalog-worktree, branch codex/finance29-v2, base 750cdda.
osstack evidence: ../osstack-evidence/finance-lab-v2 (relative to the Model container directory, not this git repository).

## Real model and design receipts

- Stitch project 10016853615379240997, screen e792c042339c456a9952665b8f561dbd, COMPLETE. Design HTML was exported and rendered in Chromium. The download-assets tool reported success but created no local directory; the actual HTML was retrieved from its returned code URL and verified separately.
- Adopted: navy/light analytical workspace, grouped sidebar, preparation/run/check steps, editable business tables, separate results and source/feedback tabs.
- Rejected: invented target-valuation inputs and decorative fixed outputs unsupported by existing v1 trading-comps. Generated mock figures and real company names are not runtime evidence.
- Three actual Claude Code calls returned modelUsage claude-fable-5-1, session 0031e930-0afa-4041-8518-8141299b88b0. osstack preserves each prompt, response and verifier state. GPT-6 challenged each response and changed the plan; no simulated model conversations.

## Three-round decisions

1. Do not assume missing numerical validation/RLS from skill names: existing v1 already has many such checks. Audit actual implementations.
2. Reuse existing ten APIs and durable research queue; no second queue or generic arbitrary-code executor.
3. Edited synthetic examples submit as existing upload mode, with visible sample-derived provenance. New schemas may express this explicitly, but historical records must not be rewritten.
4. Company update must use an actual owner-retained onepager run and immutable baseline hash, not a invented seed ID.
5. Source IDs, citation URLs or matched digits alone do not verify a financial claim. New research review must see retained source content and entity/metric/period/unit/currency context; generated inference remains explicitly AI-reviewed, not human-certified.
6. Do not disconnect the user's computer. Cloud-hosted execution plus deployed-origin review and runtime inspection is a non-disruptive proof; distinguish a cloud container's loopback from a Mac service.
7. The 19 unfinished skills are collapsed by default, not a wall of disabled cards.
8. Native XLSX/DOCX, live research and scheduled monitoring are never implied by JSON/HTML or a simulation.
9. Report and numeric benchmarks must test changed inputs, contradictions, missing evidence and actual results, not headings alone.
10. Export/feedback use immutable saved outputs, not the draft or page DOM. Runtime counts, draft package counts and deployed counts remain separate.

## Fresh cloud evidence

Observed 2026-09-06 UTC (2026-09-05 PDT):

- Tencent DescribeInstances: lhins-hok407rj RUNNING, ap-singapore-3, public IP matches research-api.osbornmodel.com DNS.
- SSH: Linux/KVM; osbornmodel-research-backend running/healthy, image b26326a, restart unless-stopped. Direct container and public ready checks succeed.
- Deployed Vercel env: RESEARCH_BACKEND_URL fixed https://research-api.osbornmodel.com; portal Supabase closdssdyuahxomxacju; all ten finance flags + trial events/history/persistence enabled. Secret values never printed or committed.
- Mac legacy backend, tunnel and health launchd jobs are disabled.
- Actual test client ran inside the existing Tencent cloud container, calling osbornmodel.com. Ten fixed synthetic runs returned201; ten owner-retained rereads returned200 and matched outputs. This is a cloud execution test, not browser usability or live-market verification.
- First test attempt failed because the bare cloud host has no Node binary. No dependency was installed: the retry used the existing cloud container Node22.23.1. Failed osstack receipt is preserved.
- Temporary test account was restored to disabled, ten temporary grants revoked, no real member changes.

First-ten browser receipt: 10 fixed samples + 10 meaningful business-input edits all returned changed business results, 30 production API responses and zero browser runtime errors. This used a local candidate UI with requests forwarded to production, not a deployed-UI claim. Subsequent mobile-only cloud-backed rerun passed with no overflow. Temporary canary account and grants were cleaned up after each run.

## Fourth actual Fable challenge and GPT-6 response

Fable reviewed a211645-character real source/contract snapshot, SHA2562d9fd6a5cc7a89dcb374dc23969ec6bd17ec96d3e0942202508ddd3ab9130d72. Actual response records claude-fable-5-1; it is not a simulated reviewer.

- Accepted: candidate numerical oracles must be reachable from executable source fixtures; retain extraction gaps/warnings; propagate insufficient-evidence into visible AI status; let analysis cite known unavailable calculations to explain gaps; match consensus periods before ambiguity checks; preserve qualitative-only entity identity; mark cash conversion unavailable for nonpositive net income.
- Accepted: DCF100-source boundary overflow; separate assumption-source rows, evaluate bridge consistency, and use a conservative previous-completed-market-date cutoff for daily OHLC because no close timestamp is supplied.
- Challenged: existing finite-output checks are enforced schema invariants, not inherently fabricated; retained with accurate wording. Do not ban signed arithmetic indiscriminately.
- Challenged: separate source dates already exist in registered runtime research samples; the chronology defect applies to candidate fixtures. Do not misdiagnose working samples.
- Challenged: f99d37b baseline runtime availability is historical, not proof that original ten lack implementations. Their live cloud executions are separately evidenced.
- Do not make original numeric expectations unavailable simply to make tests green. Broader unsupported native-office, live-monitoring or generic-scenario behavior remains explicitly scoped and is not silently promoted.

## Integration findings before deployment

- Existing production primary/verifier are DeepSeek Chat and Qwen Plus, not GPT-6/Fable. GPT-6/Fable are the rebuilding/review collaboration. Runtime identities are retained separately.
- Initial cloud-canary preflights found that a production allowlist in source omitted the already configured Qwen endpoint. Added only the official exact DashScope URL with lookalike/local/alternate URL rejection regressions. No provider configuration or account changed.
- Vercel currently uploads portal-v2 as project root. Research retention now packages a byte-identical, checked nine-file pure-source snapshot inside the portal. It does not depend on sibling files existing on a Mac or on a workstation process.
- Research lists return compact summaries, not25 entire packets; selected runs are integrity-checked owner reads. Provenance remains partial because supplied sources are not authenticated and AI review is not human verification.

## Staged first-ten release and fifth actual Fable challenge

- osstack loop_095e1607-fde3-4c4e-a55f-cf7a7da089f7 promoted exact candidate dpl_EdzGoHkwLkgsWdCqye47Bf9te6Pe to osbornmodel.com at 2026-09-06T05:31:29Z. Previous dpl_GCSeF52fru59ZoH24kUTEvp9zq64 remains the rollback target. No migrations, real-member grants, provider changes or backend restart occurred. Both new19 flags remain false.
- Before promotion, the deployed candidate itself passed10 sample+edited-business-input browser checks,30 cloud responses, zero browser errors and no mobile overflow. No local application server or request proxy was used. Earlier local-UI proofs remain separately labeled. See `../osstack-evidence/finance-lab-v2/ui-deployed-result.json` from the Model container.
- After promotion, the same ten skills passed through the actual osbornmodel.com UI with30 cloud responses and zero browser/runtime/layout failures. osstack loop_9b337073-e19a-4de4-877b-2820a40e9fa9; evidence `ui-production-result.json`. Temporary synthetic account returned to disabled, ten added grants revoked. [Manual testing guide](QUICKSTART.zh-CN.md).
- Full current portal regression:2530 passed,3 intentionally skipped. Lint:0 errors,204 warnings, including historical warnings and newly identified unused bindings being removed. Production dependency audit:0 vulnerabilities. Secret scan:clean1081 files. These current-source tests are supplementary; the directly tested deployed candidate predates the later disabled-new19 protocol/history refinements.
- PostgreSQL17 local rehearsal of27 finance-relevant migrations (unchanged pgvector-only0004 explicitly omitted) passed392 assertions and stopped its private database. This is not production migration evidence.
- Four actual research outputs (earnings and stock analysis, baseline+edited) passed technical cloud/retention checks. Fifth real Fable call then independently rejected earnings semantic acceptance: untracked prose arithmetic/wrong calculation IDs, unnecessary attribution hypothesis, misused/omitted counterevidence, incomplete missing-evidence representation and unrelated model-output drift. osstack loop_5f73067c-aef1-40a9-8771-7ddcb571a282; actual modelUsage claude-fable-5-1. Technical completion is not semantic acceptance.
- GPT-6 accepts the concrete report defects. It rejects suggested shortcuts: automatic prior-period matching by entity/metric alone, indiscriminate numeric regex matching, compulsory citation of irrelevant documents, forbidding all overlapping supporting/counterevidence references, or a new per-document cache without owner/context boundaries. The minimal correction preserves explicit comparison context, deterministic calculations, visible gaps, literal ID checks and stricter semantic review; no all29 success claim is inferred.
- The final bounded research protocol snapshot is388c7553a268695eac055dbfed8665c7520a51dc. Further real-output tests still found semantic errors despite technical completion; a fixed-budget baseline benchmark covers the remaining twelve methods without more prompt-only retries. Current primary/verifier service reliability remains a release blocker, not a reason to weaken evidence checks.
- osstack loop_23edab23-237e-43de-9814-92381b97f7ac applied only0027 at2026-09-06T05:40:46Z. SHA2561ca1115d62b6bb74a44210c84cd79c88ee04d53089b45ba29b7195e27bd35108 is now a released immutable byte baseline. Five model-version identities verified, all prior versions and member grants unchanged. Isolated migration directory excluded unfinished0028; initial dry-run capture failure occurred before any database write and is preserved separately.
- Candidate dpl_BpVLvj4U4zze7ttrStaaUxhnFHgx at https://osborn-model-n9v2z8eu9-gilosbornhellos-projects.vercel.app is READY, with calculation flag true and research flag false. Its custom-domain promotion has not happened. Vercel selected Node22.23.2 (major-only platform selection), not the local/cloud-container22.23.1; no exact-patch Vercel claim is made.

## Final source gates and candidate delivery

- Final application source commit92c0fc55c5a0bdea93ef978fc09f4c742f42fd42 includes exact authorized skill browsing telemetry. Only `{route:'/finance/lab',skillId}` is sent; no query, run ID, inputs, IP or browser fingerprint. First visit and real A→B→A selection are recorded; StrictMode repeats are deduplicated. No financial run is triggered by browsing.
- osstack loop_3bbea27a-e91a-4f19-87d1-22dc4f2d0066:2576 portal tests passed,3 existing skipped; typecheck/build/source snapshot/secret scan passed; lint0errors/191 existing warnings; npm audit0 vulnerabilities; private PostgreSQL17 rehearsal392 passed. Browser57/57 extended layouts passed without financial mutation or browser errors. These are engineering gates, not semantic certification.
- osstack loop_cd31502f-75d2-4e80-90d1-42eba620f58f built exact92c0fc5 as dpl_D2AtZiTesSxvLcUgngzPfo7sE3F1, https://osborn-model-hu0cbf230-gilosbornhellos-projects.vercel.app. Calculation flag true, research false; custom domain was kept on the tested first10 deployment during this build.
- osstack loop_bccdaa84-3700-46af-be0e-5fbf74423a18: final candidate5/5 real browser/API checks passed, including204 exact-skill activity writes. Separate read-only database check found two page-view records per skill in the exact synthetic owner/time window; temporary account was disabled and new grants removed. An earlier attempt exceeded osstack's default120-second command limit after four skills; it is preserved as a failed orchestration receipt, with exact synthetic cleanup independently recorded. The retry raised only the command timeout, not application/semantic gates.
- osstack loop_db2ce8ce-8226-4991-a043-943611a2edf9 promoted dpl_D2AtZiTesSxvLcUgngzPfo7sE3F1 at2026-09-06T06:11:50.187Z. Production alias identity verified, research ready endpoint200, no backend restart. **Rollback for this15-capability release is dpl_EdzGoHkwLkgsWdCqye47Bf9te6Pe** (tested first10 UI). Keep research false; disable new calculation flag/revert alias on regression, preserve0027 and retained runs/events. Do not roll back by starting a Mac backend.
- osstack loop_54772308-75e4-453c-ac46-755db312eb80 completed final production15 verification at2026-09-06T06:17:46.411Z. All15 sample+meaningful business edits passed on actual osbornmodel.com; new5 retained/replay/export/feedback/deep-link passed; per-skill activity persisted; first10 produced30 cloud API responses, zero browser errors or mobile overflow, and UI reported15 open. No local app server/proxy used. Both synthetic controllers completed cleanup; final read-only check confirmed disabled status and zero remaining grants. [Portable bounded release evidence](release-evidence.json).
- osstack loop_1bee6711-9000-4015-b4e7-15a8fd03ca7f added35 exact calculation grants to7 active human members. sdp1995 and synthetic identities excluded, unrelated grants unchanged, no emails. Production project defaults now enable new5 calculations and disable14 research; deployment-specific flags are verified separately.
- [Model draft PR67](https://github.com/osborn-studio/osbornmodel/pull/67) contains the implementation. [Catalog draft PR25](https://github.com/gilosbornhello/osborn-skill-catalog/pull/25) contains29 candidate0.2.0 packages. Canonical0.1.1 Hub releases are unchanged.37 exact source dependencies are pinned; packaging green does not override open=false/ready=false on14 research entries.
- [Final research benchmark](../../research-backend/scripts/finance-lab-v2/FINAL_BENCHMARK.md): all14 attempted across explicitly identified snapshots; remaining12 final-source baselines produced2 technical completions/10 failures, and both completed outputs failed manual semantic review. Final earnings baseline also failed semantic review; edited earnings failed contract. Stock's earlier technical success was not repeated on final source. Both erroneous acceptance and possible erroneous rejection were observed in the current DeepSeek/Qwen pair.
- No further prompt-only retries or structure-repair shortcuts. Completing14 requires a separate cloud model-service/configuration and bounded-cost decision, followed by frozen positive/perturbed/conflict benchmarks and actual-output review. Do not weaken source/number gates or substitute desktop Claude sessions as a production backend.

No all29-complete claim is made here. Candidate packaging, enabled runtime, real-world data coverage and semantic usefulness are separate acceptance levels.
