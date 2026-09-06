# Finance playground F0 implementation

F0 supplies the runtime contract and navigation foundation. F1–F6 remain planned;
none of their ten capabilities is advertised as executable or live-data verified.
The verified cloud-independent baseline and its 23 Hub/runtime entries remain intact.

## Navigation and release ownership

`portal-v2/lib/playground/finance-registry.ts` is the ten-capability whitelist and
single source for five navigation cards. Home, the existing Skill Hub index,
`/finance`, and the existing valuation workbench consume `FinanceNavigation`.
Statements, portfolio, company research and shared data use sections of `/finance`;
valuation links to `/valuation-workbench#finance-valuation`. There are no ten new
page routes, executors, model registrations, or invented Hub scores/releases.
The existing Hub catalog stays authoritative for published assets. The new cards
explicitly separate pending runtime availability from Hub material-quality scores.

## Trial contract and history seam

`lib/playground/trial-contract.ts` exports Zod schemas and inferred TypeScript types.
A completed trial has the capability/skill ID; skill, engine, input/output schema
versions and release digest; adapter version/digest; source provenance; run ID,
server-derived member ID, idempotency key, timestamps and exact duration; input
digest; sample/upload/live mode; separately typed data-source mode, as-of, currency,
unit, periods, sources and gaps; generator provenance; terminal outcome and artifacts;
and run-bound export/feedback evidence.

Sample only admits synthetic data, upload only user-provided data, and live only
public/licensed sources. LLM is a generator, never a data mode. LLM provenance
requires provider/model, prompt version/digest and the saved original artifact ID.
Deterministic provenance pins implementation/digest. Missing normalized facts block
a successful outcome. Failed/blocked/cancelled outcomes carry explicit error codes.
Contract validation does not replace F1–F6 numerical, source-license or gap checks.

F1 adapters must validate the contract server-side, deriving identity from existing
authentication and checking `assertSkill`/existing grant resolution before execution.
Use the existing durable run service and its idempotency mechanism for computation;
long research continues through the existing research queue. The schema's
idempotency key is metadata, not a second deduplication service. Store accepted
metadata in the existing immutable `runtime_manifest.financeTrial` and artifacts
in the existing protected result store. `lib/runs/trial-metadata.ts` validates that
metadata against the authorized history row's owner, run, skill and outcome.
Legacy histories return null rather than receiving guessed modes or provenance.
Research adapters must use their existing owner-scoped report storage and an equivalent
binding before exposing artifacts. F0 does not migrate research history or create
finance kernels. LLM replay means retrieving the original saved result, not a promise
of identical regeneration. Do not write financial source text or raw portfolios to logs.

## Generation observations and trusted events

The DCF, Pitch and Review Analyzer authenticated proxies now emit a typed
`generation.completed` observation and response headers `x-osborn-run-id`,
`x-osborn-duration-ms`, and `x-osborn-outcome`. Their JSON bodies, private caching,
cloud origins, existing access checks and time budgets are preserved. Outcomes
reflect actual upstream HTTP success/failure, including timeout/configuration errors.
These are proxy observations, not newly persisted finance runs: their IDs cannot be
used with the durable model-history event endpoint. No raw payload, user identity or
provider exception is logged, and page views remain separate usage events.

`POST /api/runs/[runId]/events` reuses session authentication, the history switch,
existing rate limiting, owner-scoped history reads and RLS. A typed body requests
JSON export or helpful/not-helpful feedback (optional bounded comment); the server
derives actor/event ID/time. Cross-owner access is rejected even for an admin.
JSON is serialized from the saved successful result; feedback can describe a failed
completed run. An export event means the server prepared the saved artifact, not
that the browser completed a download. Event-write failures return 503 and the UI
displays the failure rather than pretending the event was saved.

Migration `0020_trial_run_events.sql` adds an append-only evidence table referencing
existing model runs. Authenticated users can only read their own evidence; only the
server composition boundary can insert. Previous migrations and hashes are unchanged.
No migration was applied to a cloud database in this task.

The additive event API/UI is off by default. After reviewing/applying migration 0020
in the normal release process, enable `FINANCE_TRIAL_EVENTS_ENABLED=true` together
with the existing `RUN_HISTORY_ENABLED=true`. Disabling the new switch removes the
new run-detail actions and closes only the event endpoint; existing run history and
replay continue unchanged. No environment or deployment configuration was modified.
Future capability activation requires its own accepted release and mode-specific
availability gate; a navigation entry alone never enables execution.

## Validation

See the completion evidence below. New tests cover the ten-to-five grouping,
existing 23 routes (including dynamic model/research routes), shared card consumption,
contract modes/provenance/timing/outcomes, history binding, generation observations,
A/B isolation, authentication, failed export, feedback, spoofed identity, persistence
failure and append-only migration permissions. Database permission assertions are
static plus owner-service/HTTP tests, not a claim of live two-account cloud acceptance.

### Local completion evidence (2026-09-05)

Both packages were restored with `npm ci`, then restored again using the locally
available pinned Node 22.23.1 runtime. No dependency or lockfile changes were needed.

| Check | Result |
| --- | --- |
| Portal `npm run lint` | Pass: 0 errors, 191 existing warnings |
| Portal `npm test` on Node 22.23.1 | Pass: 1,551 passed, 1 existing cloud integration skip |
| Portal `npm run build -- --webpack` | Pass, including TypeScript and static generation; all old routes plus `/finance` and the event endpoint present |
| Backend `npm run build` | Pass |
| Backend tests excluding the two loopback suites | 516 passed, 10 existing integration skips |
| Full backend `npm test` | Not green in this sandbox: `production-refusal.e2e.test.ts` cannot bind 127.0.0.1 (EPERM); `rm2-shadow-smoke.test.ts` also requires loopback and was stopped after stalling |
| Default portal `npm run build` (Turbopack) | Blocked by sandbox DNS/font fetch and then worker loopback binding (EPERM) |
| Browser preview | Local-file URL rejected by browser security policy; no visual-browser acceptance claimed |

The Webpack build used Next's `NEXT_FONT_GOOGLE_MOCKED_RESPONSES` test hook, with
actual CSS/font binaries copied from the existing cloud-independent worktree build
into `/private/tmp/finance-f0-fonts`. This is an offline verification fixture only;
it is not committed, referenced by application code, or required by deployment.
An unrestricted CI run must still execute the default build and full backend suite.
The reduced backend command was `npm test -- --exclude tests/production-refusal.e2e.test.ts --exclude tests/rm2-shadow-smoke.test.ts`.

Clean build validation exposed pre-existing Next entry-point export/type errors.
Buffett create/list helper implementations were moved unchanged into `_handlers.ts`,
leaving only valid HTTP/config exports in `route.ts`; their existing tests and the
service-role scan still cover the moved code. An unused valuation page export was
removed (registry/card parity tests retain coverage), and the opt-in cloud test's
async RPC diagnostic wrapper now makes its intentional type assertion explicit.
No computation, workflow transition, grant rule, or queue behavior changed.
