# Finance Lab v2 — execution ledger

User requested real Stitch GUI/flow redesign, usable manual tests for the first ten and remaining nineteen Kuku-derived financial skills, GPT-6 + Claude Fable 5.1 adversarial rebuilding, cloud-only production execution, and later OsbornHub upgrade integration. This ledger is progress, not a completion claim.

## Boundaries

- Preserve existing production f99d37b and frozen v1 kernels/migrations/history.
- No new broker accounts, paid data subscriptions, notifications, trades or workstation backend dependencies. Supplied-source analytics is the minimum; live data and recurring operation have separate gates.
- An upgraded document package is not an implemented skill. A successful synthetic fixture is not evidence of live data coverage or analytical usefulness.
- Existing member exclusions, especially sdp1995, remain unchanged. Candidate work does not change production grants.

## Delivery sequence and current state

| Gate | Work | Status |
| --- | --- | --- |
| A | Real Stitch design and first-ten single-workspace GUI, editable inputs, readable results, saved-run tests | Implemented; all ten sample+edited-input cloud-backed browser checks passed; mobile overflow fixed and real-browser recheck passed. Not deployed yet |
| B | 29 distinct candidate skill contracts and executable evaluation specifications for later Hub promotion | 29 candidate packages and 116 specifications created; executable bindings being reconciled with actual runtimes. Original releases unchanged |
| C | Five remaining supplied-data kernels: DCF, sensitivity, OHLC analytics, macro vintages, monitor simulation | Kernels, owner-scoped retained API and editable UI implemented; 81 numerical/API tests pass. No cloud release yet |
| D | Fourteen remaining report/analysis capabilities: evidence-aware cloud model generation and independent review | Engine, existing durable queue integration, retention, source forms implemented; fourth-review corrections and real-provider canary in progress |
| E | Integrated routes/permissions/version registration, browser/cloud acceptance, review, deploy, Hub integration | Unified29 shell mounted; homepage entry added; migration27 prepared,28 pending; release pins and cloud acceptance pending. No production changes |

Active model worktree: finance-lab-worktree, branch codex/finance-lab-v2, base f99d37b.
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

The final release, all19 real-provider/cloud-browser gates and Hub promotion remain pending. No all29-complete claim is made here.
