# Verify-Gate Transcript — OsbornModel Increment 0 baseline

Contract: **ct_769aa4e5bb41** · Machine-readable twin: [`verify-gate.json`](./verify-gate.json)

## What was run

Executed in an isolated git worktree (`/Volumes/AIMATE_WORK/Developer/re-fund-ai-wt-inc0`,
branch `claude/inc0-baseline-evidence` off `origin/main`) — the owner's clone was not touched.

```
cd portal-v2 && npm install && npm run build && npm test
```

The CI-equivalent gate of record (`.osstack/repo.yaml`) is `cd portal-v2 && npm run build && npm test`;
`npm install` was run first to populate the fresh worktree.

## Result

| field | value |
|---|---|
| commit SHA | `da2a77901ad28a4921664deff0f4238586d5103a` |
| branch | `claude/inc0-baseline-evidence` (base `origin/main`) |
| install exit | `0` |
| **build exit** | **`0` (success)** |
| **test exit** | **`0`** |
| test files | **34 passed / 34** |
| test cases | **165 passed / 165** |
| duration (install+build+test, wall) | **17 s** |
| duration (vitest test-run subtotal) | 1.33 s |
| node | `v22.22.1` |
| npm | `10.9.4` |
| vitest | `3.2.4` |
| started / ended (UTC) | 2026-07-12T11:43:37Z → 2026-07-12T11:43:54Z |

## Golden / characterization test files at baseline

| file | cases |
|---|---|
| `tests/blth-dcf.golden.test.ts` | 13 |
| `tests/dc-idc.golden.test.ts` | 12 |
| `tests/msm.golden.test.ts` | 12 |
| `tests/logistics.golden.test.ts` | 6 |
| `tests/income-hold.golden.test.ts` | **absent — no output-level test exists** |

The four remaining registry models each carry a golden/characterization suite; `income-hold`
has none (its only appearance in the test tree is entitlement gating in
`tests/access/entitlements.test.ts`). See [`income-hold-gap.md`](./income-hold-gap.md).

## Scope confirmation

Docs/fixtures only — zero runtime, source, config, dependency, database, CI, or deployment
changes. `git diff` outside `docs/evidence/2026-07-12-baseline/` is empty at the recorded commit.
