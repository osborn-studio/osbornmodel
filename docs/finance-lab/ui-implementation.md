# Finance Lab v2 — first ten UI vertical slice

Implementation baseline: `f99d37b`, branch `codex/finance-lab-v2`.

## Delivered

`/finance/lab?skill=<exact canonical ID>` is a single active workspace. `/finance` redirects to it and preserves a skill query. Capability links select their exact skill. The desktop sidebar lists 29 canonical skills in five searchable groups; mobile uses a grouped selector. Ten skills have workspaces, gated by the existing server flags and `pageAccess`. The other nineteen say **待重建**, without runnable placeholders. Default selection prefers an authorized company onepager, then trading comps, then another authorized skill. Unknown IDs fall back; known unavailable IDs remain visibly unavailable.

Each of the ten workspaces has Chinese business sections, editable fields/tables, units, source/period/currency controls, row addition/removal, six-row pagination, sample context, limitations, and a concrete sensitivity exercise. A collapsed advanced JSON editor and import preserve complete original payloads. Blank numeric inputs stay blank; required text/numbers, duplicate IDs and ratio scale mistakes receive local validation. The server remains authoritative for complete schema, source-reference, date, precision and business constraints.

All executions POST the existing cloud endpoints. Client modules import fixture JSON, not calculation kernels. No local calculated preview is shown. Saved result views use actual output shapes for earnings, operating reconciliation, search, three statements, trading distributions, transaction distributions, currency-separated portfolio diagnosis, decision review, onepager and update deltas. No default raw JSON or iframe result wall is used. The source tab exposes retained source registries, per-record provenance paths and an optional exact JSON snapshot.

Draft edits retain the previous result with an **输入已修改** banner. Export and feedback always bind the displayed saved run, including while the draft is dirty. Replay uses the saved run ID and preserves the editing draft. History can refresh, select and read retained runs. Requests are disabled while busy, aborted/ignored on skill changes, and isolated by skill. Retried failed executions retain their idempotency key. 401/403/404/409/413/422/429/503 errors have visible explanations and retry.

## Contract decisions

- Fixed sample is an explicit `POST {action:"sample", idempotencyKey}`. Editing then choosing **运行当前输入** always submits `action:"run", mode:"upload"`; it never represents edited data as a fixed fixture. Fixture disclaimers remain visible.
- Portfolio/review input recursively records `coverage:"user-provided"`, including records and sources, without changing their source IDs, locators or dates. **Financial-facts v1 does not contain an input `coverage` field**: its strict schema rejects that property. Its existing `mode:"upload"` contract records `trial.data.mode:"user-provided"`. No immutable v1 schema was changed to add a field.
- Company update does not have a standalone editable sample fixture. Explicit sample execution saves a onepager baseline and the update in the cloud. The returned `baselineRunId` is retained while current values are edited. The existing request field is **`current`**, not `currentSnapshot`, and this endpoint does not accept an outer `mode`. The client sends only `{baselineRunId,current}`, not the returned server-owned baseline envelope. Existing baselines can also be selected through `?baselineRunId=`.
- Trading-comps exports CSV/JSON only. Its feedback goes to `/api/runs/:runId/events` with `{kind:"feedback",rating,comment?}`. Other skills use their existing finance endpoint feedback action.
- Trading comps presents peer EV/multiple distributions only; it does not invent a target valuation. Onepager valuation observations are explicitly labeled user supplied.
- Client state is retained across skill switches within the mounted page, not across browser reloads. Cloud history is the durable record. History listing remains subject to existing server retention/list limits.

## Stitch and collaboration

Read the real generated HTML from project `10016853615379240997`, screen `e792c042339c456a9952665b8f561dbd`, exported by the host at `osstack-evidence/finance-lab-v2/stitch/design.html`. The implementation follows its navy `#1f3864`, white surfaces, pale background, grouped side navigation, numbered prepare/run/check workflow, separate immutable result tabs and gold training notice. Sidebar width follows the requested 240 px. No decorative fictitious results or unsupported target valuation were copied. No font/CDN or new frontend dependency was introduced.

This is the GPT-6 UI implementation stream. Claude Fable critique, the 29-skill audit, cloud checks and real browser acceptance are host-owned parallel work. This document does not claim those checks were performed by the UI stream. `docs/finance-lab/finance29*` was not edited.

## Verification

Tests were written and observed failing before initial implementation. Additional failing validation cases were fixed for blank numeric fields, required null values, duplicates and ratio scales. The existing page-access and navigation assertions were migrated to the new route; old components and their workbench tests remain intact.

Commands run from `portal-v2`, with `PATH=/opt/homebrew/opt/node@22/bin:$PATH`:

```sh
npx vitest run tests/finance-lab/
# 44 tests passed (4 files).

npx vitest run tests/finance-lab/ tests/finance/ tests/company-onepager/ tests/company-update/ tests/three-statement/ tests/financial-facts/ tests/portfolio-review/ tests/finance-closure/ tests/playground/finance-f0.test.tsx
# 774 tests passed (61 files).

npx tsc --noEmit
# Passed.

npx eslint components/finance-lab lib/finance-lab app/finance/page.tsx app/finance/lab/page.tsx lib/playground/finance-registry.ts tests/finance-lab tests/company-onepager/page-access.test.tsx tests/company-onepager/routes.test.tsx tests/company-update/page-access.test.tsx tests/company-update/routes.test.tsx tests/finance-closure/navigation.test.tsx tests/finance/routes.test.tsx tests/financial-facts/page-access.test.tsx tests/playground/finance-f0.test.tsx tests/portfolio-review/page-access.test.tsx tests/three-statement/page-access.test.tsx tests/three-statement/routes.test.tsx
# Passed.

npm run build
# Failed: existing app-wide next/font Google downloads were unreachable.
# Fraunces, IBM Plex Mono, IBM Plex Sans failed to fetch from fonts.googleapis.com.
# No production build success is claimed; global font configuration was unchanged.
```

The focused tests cover all ten business mutations, request modes, empty/re-entered numeric inputs, reversibility/provenance, real output shapes, explicit update baseline creation and reuse, feedback endpoint differences, history/read/replay/export binding, dirty result state, late-response isolation, retry idempotency, disabled flags, denied access and legacy redirection. Route/kernel tests use hermetic stores; they are **not live cloud acceptance**. No live browser, responsive screenshot, keyboard/screen-reader or cloud persistence acceptance is claimed here; the host will perform it.

No deployment, push, production change, grant expansion, migration edit, v1 kernel edit or digest edit was performed.
