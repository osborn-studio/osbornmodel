# Sub-project B Design — Frontend Refactor (前端重构)

- **Status:** Design (2026-07-04). Part of the [osbornmodel platform umbrella](2026-07-04-osbornmodel-platform-umbrella-design.md). Depends on **A (done/live)**; is the **shell C and D plug into**.
- **Goal:** decompose the model/skill "studio" god-components into focused, testable units behind a single permission-aware **`ModelShell`**, **without changing any model's numbers or behavior**. This raises code quality and creates the C/D integration slots.

## 1. Problem (measured)

`components/` holds god-components that each mix compute + form + viz + report + data-fetch in one file:

| File | Lines | Mixes |
|---|---|---|
| `DcfStudio.tsx` | 977 | pure formatters (`num/pct/heatColor`), transforms (`buildDraft/draftToFlat`), state+fetch orchestrator, ~12 sub-components (form + viz) |
| `DcPlatformStudio.tsx` | 517 | same shape, per-phase DC model |
| `GroupEffectLedger.tsx` | 447 | signals ledger compute + tables |
| `ModelWorkbench.tsx` | 368 | generic registry-model runner |
| `MarketDashboard.tsx` | 365 | dashboard |
| `OpsDashboard.tsx` | 290 | dashboard |
| `PitchStudio.tsx` | 183 | pitch |

Plus each model page (`app/dcf/page.tsx`, `app/models/[modelId]/page.tsx`, …) re-implements the same **header chrome** inline (brand, breadcrumb, "服务端计算" badge, logout).

## 2. Decomposition pattern (per studio)

Each studio splits by **responsibility**, one file = one job:

```
lib/models/<x>/format.ts     # PURE display formatters (num/pct/axis/heatColor…) — unit-tested
lib/models/<x>/transform.ts  # PURE data transforms (buildDraft/draftToFlat…) + types — unit-tested
components/models/<x>/<X>Form.tsx    # inputs (AssumptionRail/Field/Group…)
components/models/<x>/<X>Viz.tsx     # charts + tables + hero (RangeBar/ForecastChart/RevenueSection…)
components/models/<x>/<X>Studio.tsx  # orchestrator: state + fetch(/api/…) + composes Form+Viz inside ModelShell
```

**Rule: the numbers don't move.** Pure logic (formatters, transforms, and any client-side calc) is *extracted verbatim* — same functions, new home. Server-side model math is untouched (it already lives in the backend / `lib/engine`). Golden tests (§5) pin outputs before and after each split.

## 3. `ModelShell` — the unified, permission-aware shell

Extract the duplicated page header into one server component `components/shell/ModelShell.tsx`:

```tsx
<ModelShell
  title={model.name} currency={model.currency}
  breadcrumb={[{ label: "模型", href: "/" }]}
  freshData={/* slot: C renders a "数据截至 …" banner here (null in B) */}
  historyRail={/* slot: D renders the user's prior-work rail here (null in B) */}
>
  {children /* the studio */}
</ModelShell>
```

- Renders brand + breadcrumb + "服务端计算" badge + `LogoutButton` + **account/tier chip** (reads A's `currentUser()` → shows tier, links `/account`).
- Two **reserved slots** `freshData` and `historyRail` — **null in B**, wired by C and D respectively. This is the seam that lets C/D land without touching studios again.
- Replaces the inline `<header>` in every model page and the bespoke chrome inside studios.

A parallel `SkillShell` is out of scope for B v1 (skills list stays as-is; only the runnable **model studios** are refactored — that's where the 977-line files are).

## 4. Design-system primitives

Extract the repeated inline-styled UI into `components/ui/`:
- `Card`, `MetricCard`, `DataTable` (wraps the repeated `rf-table`), `ChartFrame` (SVG viewBox wrapper used by `ForecastChart`), `Field`/`FieldGrid`/`Group` (form primitives shared across studios).
Studios import these instead of re-declaring them. This is where cross-studio duplication collapses.

## 5. Safety: golden regression tests (the guardrail)

Before splitting each studio, add a **golden test** that pins its pure outputs, so the decomposition provably changes nothing:
- `lib/models/dcf/format.ts` + `transform.ts` → unit tests over the extracted functions (e.g. `heatColor(0.5)`, `buildDraft(sampleResult)`, `draftToFlat(draft, result)`) with fixtures captured from the current code.
- Existing golden model tests (`tests/*.golden.test.ts`) already pin the **server** math — untouched.
- A lightweight render smoke per refactored studio (renders with a fixture result, asserts key numbers/labels appear) — using the repo's vitest + a minimal render (or assert the pure viz-prep functions).
Acceptance per studio: extracted pure fns match captured fixtures byte-for-byte; app builds; existing suite stays green.

## 6. Ordering (incremental, one studio at a time)

1. **`ModelShell` + `components/ui/` primitives** (foundation; no behavior change).
2. **DcfStudio** (biggest, sets the pattern) → format/transform/Form/Viz/Studio.
3. **DcPlatformStudio**, **GroupEffectLedger**, **ModelWorkbench** (apply the same recipe).
4. **MarketDashboard / OpsDashboard / PitchStudio** (smaller; same recipe, lower priority).
Each studio is an independent PR-sized unit: extract pure → golden-test → split components → swap page to `ModelShell` → verify green.

## 7. What B deliberately does NOT do (YAGNI)

No redesign / new visual language (umbrella locked "incremental", not "rewrite") — same look, better structure. No change to model math, API contracts, or the backend. No `SkillShell`/skills-page rework. No C/D features (only their empty slots). No pulling the 363-skill hub in.

## 8. Interfaces C & D depend on (why B is first)

- **`ModelShell.freshData` slot** → C mounts its "fresh data as of …" banner + the user search box here.
- **`ModelShell.historyRail` slot** → D mounts the user's prior-work list here.
- **`lib/models/<x>/transform.ts`** exports → D reads a run's structured result to persist a `memory_item`; C injects fresh facts into the studio's inputs before submit.
Locking these two slots + the transform boundary in B is what lets C and D proceed in parallel afterward without re-touching the studios.

## 9. Testing summary

Per §5: extracted pure fns unit-tested against captured fixtures; `ModelShell` renders with a fake user (tier chip shows tier; slots render when provided, absent when null); design-system primitives have basic render tests; full existing suite (94 + golden) stays green; `tsc --noEmit` clean throughout.
