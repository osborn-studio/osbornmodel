# OsbornModel — Increment 0 Baseline Evidence (2026-07-12)

This directory is the **baseline evidence pack** for the OsbornModel model-versioning &
reproducible-run-history upgrade. It is **docs/fixtures only — zero runtime changes**. Its job
is to freeze, in machine- and human-readable form, exactly what the five models are and how
well each output is actually verified *before* any version machinery is built, so later
increments cannot silently overstate verification.

## Provenance

| item | value |
|---|---|
| Execution Contract | **ct_769aa4e5bb41** (`.osstack/contracts/ct_769aa4e5bb41.md`), approval `ap_f12a50e0f009` |
| Baseline commit | `da2a77901ad28a4921664deff0f4238586d5103a` (branch `claude/inc0-baseline-evidence` off `origin/main`) |
| Product spec | `docs/PRODUCT_UPGRADE_SPEC_MODEL_VERSIONING_RUN_HISTORY.md` @ `b924e2d`, §13 Increment 0 |
| Architecture | `docs/superpowers/plans/2026-07-12-model-versioning-architecture.md` §4 Increment 0; ADR-002 (versioning), ADR-004 (income-hold golden strategy) |

## Contents

| file | what it is |
|---|---|
| `verify-gate.md` / `verify-gate.json` | Re-run of the CI-equivalent gate (`cd portal-v2 && npm run build && npm test`) at the baseline commit: commit SHA, exit statuses, test file/case counts, duration, node/vitest versions. |
| `manifest-msm.json` | MSM 开发销售型 (UW Model) — field inventory, output inventory, golden-fixture inventory, per-output verification maturity. |
| `manifest-income-hold.json` | 收购持有型 (Income & Hold) — same shape; **all outputs `uncovered`** (no test). |
| `manifest-logistics-dev-core.json` | 物流开发持有退出型 (Logistics Develop-to-Core). |
| `manifest-dc-idc.json` | 数据中心 (IDC) 开发持有. |
| `manifest-blth-dcf.json` | 百利天恒 综合 DCF 估值. |
| `income-hold-gap.md` | The coverage-gap statement for income-hold, per ADR-004. |
| `shadow-allowlist.md` | Shadow-cohort definition (`profiles.role='admin'`) — no PII. |

## Per-output verification maturity — how labels were assigned

Each output in every manifest carries one of four labels, judged strictly by **what the test
file actually asserts about that output** (with a `test file:line` citation), *not* by whether
a golden file merely exists:

- **`excel_verified`** — asserted against an Excel/spec-golden value with a tight tolerance
  (e.g. `|o − 27,080,000| ≤ 1`, or `within ±5%` of an embedded xlsx golden).
- **`characterization`** — pinned to the *current engine output* via `toBeCloseTo(baseline, n)`;
  locks against future drift but does **not** verify against external truth.
- **`invariant_only`** — only structural / accounting-identity / bounds / directional invariants
  are asserted (e.g. `equity + loan == capex_total`, `>0`, `finite`, `levered > unlevered`).
- **`uncovered`** — **no assertion references the output at all** (often it is only printed to
  the console for eyeballing). This fourth label is a deliberate honesty extension of the
  contract's three-label scheme: forcing a genuinely unasserted output into `invariant_only`
  would overstate its coverage.

### Summary (counts of outputs by maturity)

| model | outputs | excel_verified | characterization | invariant_only | uncovered |
|---|--:|--:|--:|--:|--:|
| msm | 13 | 4 | 5 | 0 | 4 |
| income-hold | 10 | 0 | 0 | 0 | 10 |
| logistics-dev-core | 12 | 1 | 1 | 5 | 5 |
| dc-idc | 11 | 0 | 0 | 9 | 2 |
| blth-dcf | 11 | 3 | 0 | 5 | 3 |

### Calibration notes (verified against the source, per checker B1)

- **blth-dcf** is the only genuinely Excel-golden model — but only on its **revenue engine**
  (`peak_revenue`, `cn_peak`, `us_peak` and the year-by-year streams, ±5% vs `..._v6.38.xlsx`).
  Its DCF valuation outputs (`ev`, `per_share`, `equity_value`, `pv_fcf`, `pv_terminal`) are
  checked only by internal accounting identities → `invariant_only`.
- **dc-idc** golden file header states *源真值 Excel 未提供* — no `excel_verified` output;
  invariants + calibrated baseline only.
- **msm** cost scalars (`total_cost`, `exit_proceeds`, `loan_amount`, `unlevered_moic`) are
  Excel/§5.7-verified; headline returns (`unlevered/levered/investor` IRR & MOIC) are
  `characterization` (calibrated baseline, diverging up to ~29% from spec targets — printed in
  the test console).
- **logistics-dev-core** strictly replicates `total_dev_cost`; `stab_yoc` hits its ±0.1%
  target but was relabeled `characterization` in CTO final review — the rent driver was
  reverse-calibrated to that same target (defaults.ts:25), so the assertion re-derives
  its own calibration rather than independently replicating Excel; a
  documented directional deviation exists (op-partner post-promote MOIC below fund, spec
  expects above). `stab_yoc`'s rent driver is reverse-calibrated to the 7.0% target — see the
  caveat recorded in its manifest evidence.
- **income-hold** has no golden file at all → all outputs `uncovered` (see `income-hold-gap.md`).

## Scope / integrity

Docs-only. `git diff` outside `docs/evidence/2026-07-12-baseline/` is empty at the baseline
commit; no secrets or PII in any file. Version-number assignment is intentionally **absent**
(blocked on the owner's B1 re-decision per ADR-002).
