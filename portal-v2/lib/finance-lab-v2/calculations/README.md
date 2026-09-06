# Five supplied-data calculation candidates

Version `2.0.0`, status `candidate`. These pure functions perform no I/O and import only Zod and sibling modules. They do not imply cloud, browser, persistence, source authenticity, authorization, native-file delivery, or production validation. The host must supply those controls and retain the input/output with an immutable versioned run.

## Host contract

`index.ts` exports `dcfWorkbook`, `sensitivityAnalysis`, `candlestickAnalysis`, `macroTracker`, and `stockMonitoring`. Each has `id`, `version`, `inputSchema`, `sample`, and an unbound-safe `calculate(unknown)` function. Input is parsed with strict bounded Zod schemas; semantic source/date/basis validations also run in `calculate`. The common `CalculationOutput` and `calculationOutputSchema` expose scalar-valued `summary`, `tables[{id, rows}]`, `checks`, `warnings`, and retained provenance. Unknown extra fields are errors, not silently dropped.

Inputs declare `inputMode` (`synthetic` or `user_provided`), an explicit `asOf`, and sources with IDs, labels and locators. Every referenced source must exist. The host must distinguish exact samples from sample-derived edits in its run record; this kernel label alone is not a synthetic-origin attestation. Sensitivity carries provenance inside `base`. Sources are supplied metadata, not independently fetched or verified.

## Exact scope and conventions

| Skill | Actual calculation | Original-contract gap |
| --- | --- | --- |
| equity.dcf-workbook | Supplied consecutive annual FCFF; year-end explicit discounting and Gordon terminal; EV/net-debt/equity/diluted-share bridge | No operating forecast, multi-variant DCF, live inputs, native XLSX or partial EV-only run when shares are missing |
| finance.sensitivity-analysis | WACC/growth Cartesian grid through the identical DCF core; invalid cells null + reason; baseline and deltas | No net-debt axis, arbitrary-model sensitivity or retained-run selection/authorization in the pure core |
| equity.candlestick-analysis | Sorted daily OHLCV, adjacent close returns, trailing moving average, close-based drawdown, body/wicks/range, sample return volatility, mean volume | No live quote route, intraday intervals, predictive pattern claims or generated chart in the kernel |
| finance.macro-tracker | Full vintage retention, latest-minus-earliest-supplied revision, eligible initial-release surprise, same-basis latest-vintage trend differences | No macro feed, causal claims, scheduled watch or notifications |
| equity.stock-monitoring | Supplied-series threshold/crossing/adjacent-return event simulation | No EPS/fundamental rules, cooldown, recurring scheduler, thesis/news monitoring, alert persistence/delivery or trading |

DCF: `valuationYear` is t=0 year-end; forecast starts at the next year and has no gaps. Rates are decimals. WACC minus growth must be at least `1e-8`. Terminal value uses the final supplied FCFF times `(1+g)/(WACC-g)` and is discounted at year N, matching explicit end-year cash flows. All FCFF and net debt use the single declared currency and monetary unit; diluted shares have an explicit independent unit scale. Net debt is debt minus cash, so negative net debt adds equity. Negative cash flows remain negative and are flagged. The result is arithmetic, not an investment recommendation.

OHLC: input order does not affect results. Duplicate dates, impossible dates, nonpositive prices and invalid ranges fail. The timestamp cutoff is resolved to the declared market timezone, with `cutoffMarketDate` retained in the result. All daily bars must be strictly before that date: same-day bars are conservatively rejected because date-only inputs cannot establish close/publication availability. Source completeness, availability and corporate-action adjustment accuracy remain unverified. Volatility uses the sample standard deviation (`n-1`) of adjacent supplied close returns; fewer than two returns gives null. It is not annualized, because trading calendar completeness is not known.

Macro: each observation date denotes the end of its measured period. An observation's `releaseAt` is its initial publication instant; each later `vintageAt` is when that revised value became available. Same-period vintages must use identical name/frequency/unit/seasonal basis and release instant. A surprise requires a supplied vintage at the initial release instant and consensus dated strictly earlier. Late consensus is retained but not used. Trend does not mix incompatible bases and does not claim real-time-vintage backtest fidelity.

Monitor: timestamp comparison uses actual instants, so timezone aliases are detected as duplicates. Crossings use previous price at/below then strictly above (or at/above then strictly below). Return thresholds are decimal returns, computed between adjacent supplied points. First-point crossing/return conditions are insufficient data; level conditions can evaluate at the first point. A fired row is a simulated condition, never an outbound action.

## Source inspection and implementation provenance

The audit inventory `docs/finance-lab/finance29-inventory.json` identifies upstream `gilosbornhello/stock-monitor` commit `49c72dd654204251a38de06cdd85e84dde2b287d`. The pinned DCF engine and macro vintage contract, plus this application's `research-backend/src/dcf/engine.ts`, were inspected as contract references. No upstream code was vendored into these kernels: the formulas and supplied-input implementation here are newly written. Thus there is no runtime source-checkout dependency or copied-source license payload. The upstream snapshot's MIT license was inspected; no upstream prompt/skill instructions were copied.

The existing application's DCF engine was not imported because it chooses forecast years from the system clock and silently substitutes zero for an invalid Gordon spread. The pinned source has improved invalid-grid metadata, but its broader operating-forecast interface is not the narrow supplied-FCFF contract. This candidate explicitly changes to an end-year convention and does not assert numerical parity with those mid-year engines.

Claude Fable reviews in `osstack-evidence/finance-lab-v2/round1-claude.json` and `round2/result.json` informed the shared-core requirement, invalid-region handling, timestamp/vintage eligibility, truthful supplied-input scope, deterministic replay tests and no-XLSX/no-live-monitor claims.

## Verification

Runtime checks are limited assertions, not independent financial verification. `finite_output` is enforced by the strict output schema, which rejects every non-finite summary/table scalar before returning. DCF EV, equity and unit-scaled per-share checks evaluate arithmetic consistency, including the sensitivity baseline. Tests deliberately tamper with bridge values to demonstrate failures. Assumption sources are retained as individual rows to support all 100 valid maximum-length source IDs without exceeding scalar output bounds. Fable runtime review findings 4/5/11 informed these regressions and explicit scope gaps; wider business oracles remain unsupported rather than being relabeled as passing.

Independent hand goldens cover at least two positive and two negative/near-miss cases per skill, with predefined perturbations. The base DCF golden is a constant annual 100 FCFF perpetuity at 10% and zero growth: EV 1,000; less net debt 100, divided by 10 diluted shares = 90. A two-year 110/121 stream gives explicit PV 200 and terminal PV 1,000. The OHLC golden uses closes 100, 110, 99: +10%, -10%, total -1%, maximum drawdown 10%, MA2 104.5, sample volatility sqrt(.02). Macro goldens retain 3.0 then 3.1 and initial prerelease consensus 2.8. Simulations test threshold crossing and -10% return conditions with zero side effects.

Run the owned tests with Node 22 and `vitest run tests/finance-lab-v2/calculations`. Candidate status must not be promoted to rebuilt/released from these unit tests alone.
