# income-hold Coverage-Gap Statement

Contract: **ct_769aa4e5bb41** (Increment 0) · References **ADR-004** in
`docs/superpowers/plans/2026-07-12-model-versioning-architecture.md` §2.

## The gap

`income-hold` (收购持有型 / Income & Hold) is one of the five registry models
(`portal-v2/lib/engine/registry.ts`). Unlike the other four, it has **no golden test file
and no characterization test file**. At baseline commit `da2a7790`:

- There is no `tests/income-hold.golden.test.ts` (nor any equivalent).
- The only reference to the model in the test tree is access-control gating:
  `tests/access/entitlements.test.ts:23` and `:26` assert entitlement to `re.income-hold`
  as a skill vs a model — these exercise the entitlement matrix, **not** the compute engine.
- Consequently **all 10 declared outputs are `uncovered`**: `going_in_yield`, `net_yield`,
  `cash_on_cash`, `unlevered_irr`, `levered_irr`, `equity_multiple`, `noi_y1`, `exit_value`,
  `acq_total`, `equity_0` (see [`manifest-income-hold.json`](./manifest-income-hold.json)).

No output of this model is pinned against Excel truth, against a calibrated engine baseline,
or even against a structural invariant. A silent change to its `compute.ts` (or to a shared
dependency such as `lib/engine/finance.ts`) would not be caught by any test.

## Remediation path per ADR-004

ADR-004 ("income-hold golden strategy (0.9.0)") sets the plan, which this statement records
but does **not** implement (Increment 0 is docs/fixtures only):

1. **Characterization floor at 0.9.0.** Increment 1 adds a characterization suite that locks
   the model's current outputs across a spread of realistic input vectors, each explicitly
   labeled *characterization — NOT Excel-verified*. This satisfies "golden coverage before
   activating its version" at the 0.9.0 maturity level while keeping the verification gap
   impossible to overlook. A coverage test then asserts every registry model has a golden or
   characterization suite (5/5).
2. **Excel golden gate at 1.0.0.** Promotion to `1.0.0` requires owner-supplied Excel golden
   truth and is a separate release; per the ADR-002/§6 maturity-only promotion branch, that
   bump changes `verificationMaturity` with no source change (identical digests) once the
   Excel golden lands.

Until step 1 ships, `income-hold` must be represented — in any manifest, UI, or API surface —
as having **zero verified outputs**, never as "covered".
