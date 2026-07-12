# Closed Loop Contract

> Repo: re-fund-ai (core_product)

<!-- Structure follows osstack supervisor `renderLoopDoc`, filled with
     repo-specific facts. Product: OsbornModel. Onboarding uses the current
     repo name; the osborn-model rename is a separate Doc 16 §9 step. -->

## Product/Repo Purpose
OsbornModel is a login-protected, multi-model real-estate underwriting (UW)
workbench. The primary product surface is `portal-v2/` (Next.js 16 App Router,
React 19, Tailwind v4, TypeScript strict): users enter inputs/assumptions, a
server-side "black box" runs the formulas, and the UI renders IRR / MOIC / cash
flows / sensitivity / profit waterfall. Model definitions, calculation
correctness, provenance, and versioning are the core assets — not any single
page. Companion surfaces: `portal/` (v1, superseded) and `research-backend/`
(Hono + SQLite long-task diligence backend, deployed separately).

## Inputs
- Model input forms and assumptions submitted through portal-v2.
- Model/spec definitions (`MSM_Model_Portal_DevSpec.md`, golden fixtures under
  `portal-v2/tests/*.golden.test.ts`).
- Company-diligence jobs proxied to `research-backend`.

## Judgments
Quality = financial-calculation correctness against documented golden truth
(deterministic scalars, unlevered MOIC, YoC reproduce exactly; IRR / levered /
investor / promote metrics are documented deviations per spec §11 "Excel is the
source of truth, report the delta"), TypeScript-strict type safety, and the
black-box guarantee (no formula source ships in the browser bundle).

## Actions
Under policy `mode: propose` the loop proposes changes on a branch/worktree and
opens a PR; it does not auto-apply. Owner-gated repo.

## Verification
- `cd portal-v2 && npm run build && npm test`

This is the documented CI-equivalent auto-gate (docs/VERIFY.md, docs/DEPLOY.md).
There is currently **no** `.github/workflows` CI. `next build` enforces
TypeScript strict (no separate typecheck script exists); `npm test` runs the
Vitest golden/regression suite over the financial models. `npm run lint`
currently fails (no `eslint.config.*` yet) and is therefore NOT part of the gate.

## Feedback Assets
_Eval cases, pitfall lessons, knowledge memories, and runbook notes distilled
from failed runs. Seed: the golden model tests under `portal-v2/tests/` and the
Codex review/fix log in docs/VERIFY.md._

## Improvement Proposals
_Risk-rated changes derived from feedback assets (eval/test/docs = low,
prompt/skill = medium, policy = high)._

## Self-Update Gates
- Low-risk changes may auto-apply only after deterministic gates pass.
- Prompt/skill changes require human approval.
- Policy/routing/evaluator changes require human approval and an anchor-case check.

## Human Approval Boundaries
- No destructive or irreversible action without human approval.
- No evaluator promotion without anchor cases.
- Production deploy to Vercel (osbornmodel.com), database migrations, secrets, and external
  writes require explicit owner approval (per policy.yaml `requires_approval` /
  `forbidden`).

## Metrics
_Loop success rate, cost, and domain outcome metrics (golden-test pass rate,
build/typecheck green, black-box constraint upheld)._

## Evaluator Epochs
_Each evaluator version is frozen inside an epoch; challengers must beat the
incumbent on anchor cases before promotion._

## Anchor Cases
_Human-reviewed reference cases used to keep evaluators honest. Seed anchors:
`msm.golden.test.ts`, `blth-dcf.golden.test.ts`, `dc-idc.golden.test.ts`,
`logistics.golden.test.ts`._

## Adversarial Cases
_Cases where an evaluator disagreed with a human verdict._
