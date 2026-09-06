# F5 pure extraction and normalized adapter

Verified source: `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2`, HEAD and Git object `49c72dd654204251a38de06cdd85e84dde2b287d`. Extraction used `git show` at that full commit, not a moving branch. This path is evidence only and is never used at runtime.

MIT copyright and permission notice are retained verbatim in `LICENSE` (SHA-256 `e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48`).

Extracted minimum:

- `src/lib/finance/model-contract.ts`: `buildTransactionComps`, its transaction interfaces, error class, finite/text/date checks and distribution/percentile helpers. No other model functions.
- `src/lib/finance/fixtures/transaction-comps-demo.json`: verbatim upstream fixture. The normalized shared synthetic `fixture.json` separates USD from millions, labels 100% equity-value assumptions, preserves consideration numbers, adds visible locators and explicit stage/price provenance. It is illustrative, not a factual reinterpretation of real deals.
- `src/lib/portfolio/diagnosis.ts`: pure diagnosis function and private helpers, only imports redirected to local minimum types.
- `src/lib/portfolio/pnl.ts`: only `unrealizedPnl` and `Pnl`; no mixed-currency `portfolioSummary`, account lookup or decision retrieval.
- `src/lib/portfolio/review.ts`: pure scoring and exchange-date helpers; imports redirected to local minimum types.
- `types.ts`: only numeric kernel fields and the pure `classifyMarket` helper from `src/lib/utils.ts`. The adapter applies a stricter supported-ticker syntax before diagnosis; it rejects inferred-market/caller-currency conflicts.
- `tests/portfolio-review/upstream-*.test.ts`: relevant transaction, diagnosis, review and unrealized-P&L tests. Imports and test fixture types adapted; unrelated test suites removed. Upstream math bodies and independent expected vectors retained.

No service, Supabase, provider, market-data client, agent or Alpha runtime module was copied. Production imports resolve inside this repository. The F5 adapter consumes the F0 `RunStore`, owner-history, trial metadata and event ports, canonical digests, and the existing F1 CSV-cell escaping utility. It does not fetch a provider or execute user code.

`manifest.json` hashes filenames, a NUL separator, raw file bytes, and a trailing NUL, in the listed order. It includes pure kernels, normalized schema/adapter, runtime, HTTP handlers, both fixtures and license. Each capability pins 1.0.0 independently to this shared artifact. Extraction byte hashes are additionally frozen in `artifact.test.ts`.

Adapter rules:

- Strict schema version 1.0.0, no unknown fields, finite numbers bounded to ±1e12 and minimum nonzero precision 1e-8. Complete source document ID, visible locator, as-of, period, basis, unit, currency and coverage are mandatory on every record. Missing prices/financial fields are explicit nulls. Uploads must label user-provided coverage throughout; sample mode must exactly equal the synthetic fixture.
- Transactions include only completed majority-control deals whose price source matches the chosen agreement/announcement cohort, with supplied dates, positive price/denominators, matching reported basis/LTM period/unit/currency and validated EV bridge. The equity value must explicitly represent 100% equity. Stake consideration is excluded, not silently grossed up. Cross-currency deals are always excluded, even with caller FX provenance. FX is disclosed, never fetched or used for implicit conversion. Stale age is relative to the supplied as-of and explicit maximum age.
- Portfolio prices and position currency must match supported ticker market, unit, basis and reporting period. Quotes must match the document as-of. Zero/closed positions do not contribute. A missing price is null; within-currency sums disclose the quoted subset, incomplete coverage and concentration scope. Zero-cost percentage P&L is unavailable rather than the upstream kernel's zero. There is no cross-currency total.
- Review keeps an independent copy of the prior decision, including its original timestamp/action/confidence/thesis/source. Bars must be ordered and bounded. Each window requires base plus 5/20/60 observations with valid positive prices and compatible currency/unit/basis, including intermediate observations. Unavailable windows remain null, genuine flat returns are zero. Outcomes/facts and the separate immutable run never update a decision table. Observation counts are caller-supplied, not proof of a complete exchange calendar or causality.
- Shared document currency/unit are transaction reference dimensions, not portfolio aggregation dimensions. Portfolio buckets and each review record retain their own dimensions visibly.

## Verified original Git blob bytes

| Source file | SHA-256 at the pinned commit |
|---|---|
| `src/lib/finance/model-contract.ts` | `bb8252dee4f4b53f5d900ee413f4c1846d4956d4e1180ab91137552a4b79c427` |
| `src/lib/finance/fixtures/transaction-comps-demo.json` | `34c9fc313336bfe0dd3ee5570e917dabb91203ea0807a51e877fe90fd4d1a002` |
| `src/lib/portfolio/diagnosis.ts` | `5888403308211a13c5a0fdebbbaa4e70de1f40cbefcb831a52824dd3fe2ee2f0` |
| `src/lib/portfolio/pnl.ts` | `6aa70d204090b2d923a204ee222da90d04be6119026e2f99807cb580f50cefc4` |
| `src/lib/portfolio/review.ts` | `78a9ea5a867f8ced5d5b9a886a693f5d099df7b0ea985ef22b176f3a6cce7b5f` |
| `src/lib/utils.ts` | `b30eb6664d42b4583f3a415b2288bfec742fd41937a84575d4721585c28eaec5` |
| `LICENSE` | `e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48` |
