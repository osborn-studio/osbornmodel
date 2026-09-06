# F4 financial facts · 1.0.0

Verified source repository: `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2`.
Verified HEAD and extracted commit: `49c72dd654204251a38de06cdd85e84dde2b287d`.
All extraction used `git show <commit>:<path>`; working-tree modifications cannot affect the release. This path is provenance only, never a build or runtime dependency.

| Pinned source blob | SHA-256 |
| --- | --- |
| `src/lib/research/analysis-contract.ts` | `dafdd44dae0e176a2ad376d882496d51b6ecc03a7e864526182b84152f40e09c` |
| `src/lib/research/update-contract.ts` | `b4a677b711d8843762083a657e5dc2b823f600d57241907ba9b5015a3f9a1fba` |
| `src/lib/research/analysis-contract.test.ts` | `14604785a6fa4b6292131447fd842d5e044dfc5b8541519488b35bfb7a0e8873` |
| `src/lib/research/update-contract.test.ts` | `723165b1d0f6bec2e54787e7c0bdbf86454f50b2fed611987ff84ad9580aa4e5` |
| `LICENSE` | `e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48` |

Minimum extraction:
- `analysis-contract.ts`: `buildEarningsInterpretation`, `buildOperatingDriverReconciliation`, their types and validation helpers. Removed unused market-observation imports. No industry analysis or other Alpha code.
- `update-contract.ts`: `SourcedObservation`, earnings comparison/note types, `buildEarningsCommentaryBridge`, and their helpers. No company update, timeline or other subsystem.
- Exact function bodies are unchanged. Relevant upstream tests and embedded sourced-observation fixtures live in `tests/financial-facts/upstream-*.test.ts`; only imports/unrelated tests were removed.
- `LICENSE` retains the exact pinned MIT bytes. The combined `fixture.json` is a new, synthetic teaching dataset with 120 actual, 100 prior, 110 consensus, OCF 90 and net income 75; contributions 70 + 30 + 20 + 0 = 120. It is not a real issuer or live data.

`manifest.json` pins the shared versioned cloud artifact and each of the three separately permissioned skills at 1.0.0. Its digest covers filename + NUL + raw bytes + NUL for every listed file, in order. Migration 0024 registers that digest for each model identity; no runtime filesystem reads are needed.

Adapter policy beyond upstream:
- Strict normalized numeric facts and explicit reference roles; no implicit benchmark selection.
- No conversion across currencies, units, basis, entities or measurement periods. Prior comparisons are conservatively YoY: immediately preceding same fiscal quarter or full year. Upstream alone does not constrain prior periods this way.
- Missing facts/metadata yield unavailable comparisons; actual, prior and consensus/estimate remain separate objects. Absent consensus yields `surprise: unavailable` with no expectation language.
- Cash conversion requires same-entity, same-period, same-currency/unit/basis actual OCF and net income. Zero NI yields no ratio.
- Drivers are explicit, additive contributions in the total's unit, not raw volume/price measurements. Expected keys are unique; unexpected keys and duplicate contribution facts are rejected. Relative tolerance is bounded 0–10%; default fixture uses 0.1%. No inferred balancing plug or causal attribution.
- Management claims and analyst inferences are distinct, sourced caller-authored lists; neither is generated as fact.
- F0's single summary currency/unit/as-of is explicitly scoped to `contextFactId`, the first complete monetary fact. Per-fact dimensions remain visible and authoritative. Multiple currencies are never aggregated. If no such context exists, retain a failed/blocked F0 run with gaps; preview/history/feedback remain available, successful exports do not.

No provider, external fetch, LLM, desktop runtime, trade action, recommendation, or production configuration is introduced.
