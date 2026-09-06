# Finance 29: contract audit and rebuild specification

Status: proposed rebuild specification, not implementation or release acceptance. Audit date: 2026-09-05 PDT. Model baseline: `f99d37b`. Upstream inspected: `gilosbornhello/stock-monitor@49c72dd654204251a38de06cdd85e84dde2b287d`.

## Outcome

All 29 canonical catalog packages exist and are `0.1.1`, private, draft. The static inventory calls 19 native and 10 composed reuse. Those labels mean an upstream implementation mapping exists, **not** that a complete hosted analytical skill exists. The historical runtime inventory records 29 fixture/contract passes and **zero live-network verifications**. This audit inspected existing code and test expectations; it did not rerun their historical tests or verify production.

The current Model first-ten implementation is valuable infrastructure: six pinned deterministic kernels cover ten skills with `1.0.0` runtime versions, retained-run provenance, owner/permission checks, exports and replay. It is intentionally limited to synthetic or user-supplied facts. It is not the 29-skill rebuild.

[Machine-readable inventory](./finance29-inventory.json) contains each canonical package path, declared inputs/outputs, source file hashes, exact historical tests/assertions, tools, classification, Model gap, proposed UI, cloud dependencies and golden/negative expectations. Paths under the catalog and pinned upstream are **audit/build-time references only**, never runtime dependencies.

## Evidence and scope

- Catalog root: `/Volumes/AIMATE_WORK/Developer/CodeX/osborn-skill-catalog`.
- Canonical packages: `skills/<namespace>/<slug>/skill.json` and `SKILL.md`; all 29 ID-to-directory mappings and all static entrypoint files were checked to exist.
- Static source: `initiatives/kuku-finance-29-evidence.json`.
- Historical runtime source: `initiatives/kuku-finance-runtime-evidence.json`. It distinguishes report-contract, agent-loop, workbook recalculation/render and other scopes; do not flatten these into “production-ready.”
- Upstream root: `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2`; HEAD matched the pinned full commit above.
- Model: `portal-v2/lib/finance-kernels/*` manifests, runtimes, schemas and `GOLDEN.md`; broader scope and verification limitations in `docs/handoffs/2026-09-06-finance-playground-final-closure.md`.
- This is a local implementation audit, not current market research. All numeric examples below are synthetic fixtures or arithmetic expectations.

## Material contract gaps

These are fidelity differences from the original broad catalog contracts, not an instruction to buy providers or implement every integration. The minimum meaningful rebuild below can run entirely on user-provided source packets. Each narrowed outcome must have an honest capability label/version and visible unsupported promises.

1. **Search identity drift:** catalog `finance.data-search` promises securities, quotes and financial metrics. Its upstream tests exercise database-first security resolution, while Model's same-ID adapter searches a caller-supplied fact array. These are distinct operations. The minimum may be supplied-source financial search, explicitly labeled/versioned; broad security/live search is a separate extension, never a silent endpoint change.
2. **Report validator is not research:** `report-contract.ts` counts ordered sections and validates one trailing JSON block. Company/industry/chain/theme/diligence evidence mostly proves this gate. It does not test whether claims are true, citations support claims, sources are complete or conclusions are analytical.
3. **Assemblers are not analysts:** onepager, publication, event, macro/policy and industry-impact contracts organize supplied prose, facts, rankings or hypotheses. This is useful reusable validation, but calling it a completed research engine is misleading. The caller often supplies the very conclusion the skill should help produce.
4. **Artifact delivery narrowed:** upstream fixtures include one-page DOCX and finance XLSX render/recalculation receipts. Current Model first-ten exports are JSON, HTML and/or CSV. A promised editable workbook is not delivered by a CSV; a one-page HTML preview is not a native DOCX receipt.
5. **Comps outcome narrowed:** both comps kernels calculate sample EV/multiples/statistics but do not produce target-company implied valuation. The catalog explicitly promises that bridge. Add target metrics and EV-to-equity assumptions or visibly narrow/reversion the published contract.
6. **Analysis narrowed:** operating analysis adds supplied driver contributions; it does not derive a price-volume-mix bridge. Model earnings comparisons are YoY-only, whereas upstream fixtures include sequential-quarter comparisons. Preserve the distinction in input schema and UI.
7. **Recommendation mismatch:** upstream `hiphon-pm-deepdive` requires buy/hold/sell and position/entry/stop fields. Existing Model trial scope promises no new investment recommendation. Decide and version the analytical output policy explicitly; never copy the upstream summary uncritically into a restricted trial.
8. **Monitoring not proved live:** cron authorization and monitor state tests do not prove hosted scheduling, notification delivery, cooldown behavior under real retries, or cancellation. A monitor draft and an activated monitor must remain distinct.
9. **Source IDs are not source verification:** a nonempty ID or `authoritative_source: true` is not authenticity. Minimum upload-based runs bind each fact to uploaded content, hash and exact locator, with supplied metadata labeled unverified. Independent URL/authenticity verification applies only if retrieval is actually performed.
10. **License/release status:** wrappers are private/draft and carry UNLICENSED declarations; upstream reuse notices remain separate. Historical fixture success does not grant commercial redistribution or authorize public release.

## Recommended rebuild structure

The required outcome is useful analytical skills in a cloud playground, not mandatory live brokerage integration, autonomous retrieval, recurring alerts or native Office output for every skill. Start with clearly labeled synthetic/upload modes. A genuine calculation or substantive synthesis from a supplied source packet is meaningful; asking the user to supply the finished conclusions and formatting them is not.

The minimum cloud path uses the existing approved hosted application, tenant-scoped run/evidence storage and, for generated research, an existing approved hosted model/worker. No new market-data supplier or account connection is needed. If hosted synthesis is unavailable, that research capability is blocked; do not substitute template filling and call it rebuilt. Native XLSX/DOCX and recurring delivery may be added later with their own scope, authorization and acceptance gates.

Use one shared cloud runtime and a small set of typed capability families, with **29 distinct outcome contracts**, instead of 29 independent miniature applications:

- Evidence/data: uploaded source packets, explicit entity/period/basis mappings, OHLCV and macro/policy input tables; optional live retrieval is separate.
- Deterministic calculations: portfolio/review, earnings and operating bridges, three statements, DCF/sensitivity, trading/deal comps.
- Research workflows: supplied source packet → normalized evidence → explicit analytical method → claim review → retained report. Company and industry workflows may share components but must have different deliverable acceptance.
- Results/artifacts: readable task-specific web output and actual supported JSON/HTML/CSV exports. Optional native DOCX/PDF/XLSX workers need separate recalculation/render tests when offered.
- Monitoring minimum: on-demand rule evaluation against supplied timestamped evidence. Optional recurring scheduling and event delivery require separate exact human authorization.

Cloud-only means no workstation, local skill-catalog checkout, desktop CLI, arbitrary subprocess runner, localhost or tunnel in production request paths. Build-time extraction of pinned reviewed source is compatible with cloud-only operation. Credentials belong only in server/worker configuration. Each run retains input/schema/skill/engine versions, model/provider identity when used, source-content hashes, cutoff, generator settings, and artifacts.

Keep the first-ten release/kernel digests frozen. New broad analytical adapters must receive new versions and explicit migration mappings. Reuse their owner isolation, idempotency, immutable history, replay/export and feedback mechanisms. Do not equate an active version record with live-data acceptance.

## Manual-testing GUI acceptance

Every skill needs a useful task-specific editor, not a raw JSON textarea as the primary workflow. Advanced JSON import remains valuable.

A tester must be able to: choose a supported synthetic/upload mode (live only if implemented); load a clearly labeled sample; supply actual task inputs; inspect extracted facts before running; edit assumptions with units; understand missing-data blockers; execute; see a readable output; click a claim/number back to evidence; compare against expected checks; export the format promised by this bounded version; reopen the same run; refresh into a new run; and record feedback tied to immutable output.

Show availability honestly: a card may be discoverable yet “not implemented,” “upload-only,” “cloud credentials missing,” or “live verified.” Do not show all 29 as working just because a route exists. Use skill-specific views: OHLCV chart, financial bridge, forecast statements, comps table, one-page document, long report, timeline, chain graph, vintage comparison or monitor simulation.

## Golden and release gates

Each row below includes existing expected behavior and a required negative case. Existing shape tests are retained as regression checks, **not** relabeled as analytical goldens.

For each rebuilt skill add two positive tasks and two near-miss/negative tasks, plus:

- Independent hand-calculated numerical expectations and method-specific tolerance; no golden generated by the implementation under test.
- A frozen permitted source packet with exact claim-to-source/locator expectations; source conflicts and missing values must stay visible.
- A semantically difficult held-out task assessed against a rubric for completeness, correctness, reasoning and usability. Do not score merely by headings/JSON shape.
- Named artifact verification for the actual bounded format: checks, readability and matching retained result. Native-file type, editable formulas and recalculation/render verification become gates only when those formats are offered.
- Real-browser evidence for input → run → evidence → export → reopen/refresh/feedback.
- Existing-cloud staging evidence for authentication/tenant isolation, allowed endpoints and persisted artifact/replay; queued generation adds retry/cancellation and quota/timeout tests. No new provider is prerequisite.
- Optional live-provider acceptance separately from supplied-source fixtures. A source outage is a truthful unavailable result, not permission to fabricate a result.

No production activation, deployment, publication, provider spending beyond granted scope, monitor activation, notification or trade is authorized by this document.

## Per-skill specification

“Model” below names an existing first-ten kernel, not a claim of complete coverage. A dash means no corresponding first-ten kernel; adjacent older Model applications may exist and require separate compatibility evidence.

### 1. `finance.portfolio-diagnosis`

- Canonical package: `skills/finance/portfolio-diagnosis` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: deterministic-calculation. Existing output: JSON/CSV/HTML. Model: portfolio-review.
- Actual task inputs: 持仓快照与计价时点; 基准/目标仓位与风险约束; 待复盘决策或期间.
- Promised outputs: 持仓诊断摘要; 集中度与损益归因表; 风险/数据缺口与人工行动清单.
- Manual GUI: Upload dated positions/transactions CSV; edit shares, cost, price, currency and benchmark; inspect concentration and unpriced rows.
- Minimum useful rebuild: From uploaded positions, dated prices and optional transactions, calculate per-currency market value, P&L, concentration and explicit missing-price coverage; explain which risk findings follow from those calculations. No brokerage connection or FX aggregation required.
- Optional broader roadmap (not required for the minimum): Add authenticated cloud position/quote ingestion and durable account snapshots; reconcile cash and corporate actions before P&L attribution. Keep account connections optional.
- Current gap: Only supplied snapshots and per-currency buckets; no account connection, FX or full attribution.
- Golden expectation: 10 shares at USD 120 with USD 100 cost => market value 1200, unrealized P&L 200, single priced-position weight 100%, HHI 1. HKD 1000 stays separate.
- Negative acceptance: Missing price is unpriced, not zero; refuse mixed-currency grand total without a sourced FX policy.
- Source entrypoints: `src/lib/agent/tools.ts`, `src/lib/portfolio/diagnosis.ts`, `src/lib/portfolio/review.ts`, `src/lib/portfolio/pnl.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 2. `equity.stock-analysis`

- Canonical package: `skills/equity/stock-analysis` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: agent-method-plus-shape-gate. Existing output: Markdown + trailing JSON. Model: —.
- Actual task inputs: 公司名称或 ticker; 研究截止日与市场; 关注问题、持仓背景和时间范围.
- Promised outputs: 股票综合分析报告; 关键变量与证伪条件; 来源、时点和未覆盖项.
- Manual GUI: Resolve company/ticker, cutoff and question; upload filings; select horizon; review sources and assumptions before running.
- Minimum useful rebuild: From a user-supplied filing/source packet and question, extract cited financial/business facts, compute applicable ratios or a supplied-input valuation, synthesize thesis and counterevidence, and return a substantive source-linked research draft without a mandatory buy/sell rating.
- Optional broader roadmap (not required for the minimum): Host bounded research tool loop in cloud; retrieve and reconcile filings; calculate valuation separately; create source-linked thesis, counterevidence and scenario report.
- Current gap: No corresponding first-ten kernel. Upstream deep-dive JSON requires buy/hold/sell, position_pct and entry/stop fields; this conflicts with a no-new-recommendation trial unless the contract is deliberately revised.
- Golden expectation: Pinned six-section hiphon-pm-deepdive report plus one final schema-valid JSON passes archive gate; wrong section order or multiple JSON blocks fail. This proves structure, not stock-analysis quality.
- Negative acceptance: A polished unsupported claim must fail evidence-quality acceptance even when shape validation passes.
- Source entrypoints: `src/lib/agent/methods/hiphon-pm-deepdive.ts`, `src/lib/agent/methods/report-contract.ts`, `skills/stock-research-superpower/SKILL.md`, `src/lib/agent/tools.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 3. `finance.investment-review`

- Canonical package: `skills/finance/investment-review` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: deterministic-calculation. Existing output: JSON/CSV/HTML. Model: portfolio-review.
- Actual task inputs: append-only 决策记录; 复盘期间、基准和价格序列; 持仓与现金流变化.
- Promised outputs: 投资复盘报告; 收益/基准/决策归因; 规则修订与待验证假设.
- Manual GUI: Select an immutable prior decision and review date; upload benchmark/price history and cash flows; inspect available review windows.
- Minimum useful rebuild: From an uploaded immutable decision plus dated price/benchmark series, calculate available forward-window returns and benchmark differences and assess the original thesis against supplied subsequent evidence; keep decision quality distinct from outcome and expose unavailable windows.
- Optional broader roadmap (not required for the minimum): Add cloud historical adjusted-price ingestion and benchmark alignment; preserve decisions append-only; distinguish decision-quality review from realized performance.
- Current gap: Supplied close-bar endpoint returns only; not full cash-flow-adjusted attribution, live history or benchmark sourcing.
- Golden expectation: Base 100, nth close 100+n => 5%, 20%, 60% at 5/20/60 windows; 6 observations support only 5d. Hold produces no directional hit score.
- Negative acceptance: Unavailable/zero base or insufficient window stays unavailable; never rewrite the original decision.
- Source entrypoints: `skills/hiphon-pm-track/SKILL.md`, `skills/hiphon-pm/scripts/score-calls.sh`, `src/lib/portfolio/review.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 4. `equity.candlestick-analysis`

- Canonical package: `skills/equity/candlestick-analysis` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: data-route-not-analysis-proof. Existing output: Structured OHLCV JSON + analysis contract. Model: —.
- Actual task inputs: ticker、周期和复权口径; 结构化 OHLCV 与数据时点; 待验证的形态或策略.
- Promised outputs: K 线结构分析; 信号与区间表; 数据质量、失效条件和限制.
- Manual GUI: Choose resolved security, date range, interval and adjustment; view interactive OHLCV with data-quality badges and explicit indicator settings.
- Minimum useful rebuild: From uploaded OHLCV with interval/adjustment metadata, validate bar integrity and calculate explicitly defined returns, trend/volatility/volume measures and any claimed patterns; show a chart, numeric evidence and invalidation conditions. Retrieval routes alone do not meet this minimum.
- Optional broader roadmap (not required for the minimum): Reuse kline reliability and routing; add validated deterministic indicators/pattern definitions and sourced analytical interpretation.
- Current gap: No first-ten kernel; route tests prove bars and reliability metadata, not pattern analysis or strategy validity.
- Golden expectation: Public 1D route maps to complete market/timezone/range/source metadata; degraded usable bars preserve fallback/adjustment fields.
- Negative acceptance: Reject unsupported Taiwan intraday and invalid ranges; no secret-bearing upstream error details.
- Source entrypoints: `src/lib/chart/kline.ts`, `src/lib/data/kline/reliability.ts`, `src/app/api/kline/[ticker]/route.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 5. `finance.earnings-interpretation`

- Canonical package: `skills/finance/earnings-interpretation` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: deterministic-bridge-plus-document-gap. Existing output: JSON/HTML (native document absent in Model). Model: financial-facts.
- Actual task inputs: 财报/公告/电话会材料; 历史与一致预期口径; ticker、报告期和研究截止日.
- Promised outputs: 财报解读; 实际-预期-前值差异表; 页码/来源与会计口径说明.
- Manual GUI: Upload earnings release, prior filing and optional dated consensus; preview extracted metric/basis table; edit mappings, then compare.
- Minimum useful rebuild: From uploaded results, prior-period and optional dated consensus excerpts, extract and confirm facts, calculate comparable deltas/cash conversion, and synthesize cited guidance/one-off findings with visible accounting and missing-consensus limits.
- Optional broader roadmap (not required for the minimum): Build cloud filing extraction with page locators, consensus vintage rules, one-off/guidance evidence and narrative tied to bridge results; export reviewed document.
- Current gap: Model accepts caller-authored facts, YoY prior only and omits full document extraction/synthesis; original upstream test compares Q2 with Q1, so do not treat schemas as identical.
- Golden expectation: Actual 120 versus consensus 110 => +10 and 10/110; versus prior 100 => +20 and 20%; CFO 90 / NI 75 => 1.2.
- Negative acceptance: GAAP/non-GAAP or currency/period mismatch is incomparable; no consensus means no beat/miss; zero NI means unavailable ratio.
- Source entrypoints: `src/lib/research/analysis-contract.ts`, `skills/earnings-research-book/SKILL.md`, `skills/earnings-research-book/scripts/generate_earnings_research_book.py`, `src/lib/agent/tools.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 6. `finance.data-search`

- Canonical package: `skills/finance/data-search` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: identity-search-vs-fact-search-contract-drift. Existing output: JSON/HTML. Model: financial-facts.
- Actual task inputs: 公司/证券/指标查询; 市场、期间和截止日; 所需来源层级与输出格式.
- Promised outputs: 金融数据结果表; 来源与时点清单; 缺失、冲突和权限说明.
- Manual GUI: Company/security/metric query with market, period and cutoff; show disambiguation, matching facts, provider timestamp and source.
- Minimum useful rebuild: Search within a supplied source packet and its extracted fact table, returning matching entity/metric/value/period/basis and exact source locators; label as supplied-source financial search, not security discovery or live quote retrieval.
- Optional broader roadmap (not required for the minimum): Separate security resolution, market quote retrieval and financial-fact search; cloud providers populate a provenance-preserving normalized fact store.
- Current gap: Original evidence is database-first security identity lookup; Model only filters supplied facts. Neither alone fulfills the broad financial-data-search contract.
- Golden expectation: Exact database identity lookup returns deterministic order with ambiguity; empty upstream query returns []; inactive identity is visible but not selectable. Keep separate supplied-fact tests.
- Negative acceptance: No invented match when provider/auth unavailable; no silent reinterpretation of empty-query behavior across APIs.
- Source entrypoints: `src/app/api/search/route.ts`, `src/lib/securities/search.ts`, `src/lib/agent/tools.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 7. `finance.macro-tracker`

- Canonical package: `skills/finance/macro-tracker` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: caller-evidence-organizer. Existing output: Structured JSON tracker specification. Model: —.
- Actual task inputs: 指标篮子、地区和频率; 官方数据源、vintage 与发布时间表; 资产/行业传导假设.
- Promised outputs: 宏观跟踪面板规格; vintage 与修订日志; 情景、传导假设和监控草案.
- Manual GUI: Select country/indicator basket/frequency and cutoff; show release calendar, vintage timeline and explicit monitoring draft.
- Minimum useful rebuild: From uploaded dated observations and optional prerelease consensus, compute vintage revisions/surprises and trend summaries, preserving frequency/seasonal-basis distinctions; offer an on-demand tracker view and watch-rule draft only.
- Optional broader roadmap (not required for the minimum): Add official series ingestion, immutable vintages, release calendar and cloud scheduler dry-run; separately confirmed activation/notifications.
- Current gap: Pure contract sorts supplied vintages and emits draft flags; it does not ingest, schedule or deliver notifications.
- Golden expectation: Vintages 3.0 then 3.1 retain both with revision +0.1; initial 3.0 against prerelease consensus 2.8 => surprise +0.2.
- Negative acceptance: Duplicate/pre-release vintages fail; after-release consensus cannot support surprise; dry-run never sends.
- Source entrypoints: `src/lib/research/macro-policy-contract.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 8. `finance.operating-analysis`

- Canonical package: `skills/finance/operating-analysis` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: deterministic-reconciliation. Existing output: JSON/HTML. Model: financial-facts.
- Actual task inputs: 财报与分部/经营 KPI; 历史期间、币种和会计口径; 对标公司或目标假设.
- Promised outputs: 财务运营分析; 驱动树与勾稽表; 同口径对标、异常和问题清单.
- Manual GUI: Upload segment/KPI disclosures; map period/unit/basis and price-volume-mix contributions; inspect driver tree and unresolved differences.
- Minimum useful rebuild: From supplied segment/KPI facts, calculate disclosed growth/margins and reconcile explicitly supplied contributions under a declared method; derive source-linked anomalies and questions instead of repeating a filled driver template.
- Optional broader roadmap (not required for the minimum): Add disclosed-KPI normalization, explicitly selected bridge methodology and sourced peer benchmarks; explanatory text must distinguish disclosed claims from inference.
- Current gap: Adds caller-supplied contributions; does not derive a genuine price-volume-mix bridge or establish causality.
- Golden expectation: Volume 70 + price 30 + mix 20 + other 0 reconciles total 120 with gap 0; volume 60 gives total 110 and gap 10.
- Negative acceptance: Missing expected driver yields unavailable total; mixed units/bases fail; never relabel unexplained residual as explained.
- Source entrypoints: `src/lib/research/analysis-contract.ts`, `src/lib/agent/methods/company-diligence.ts`, `src/lib/agent/tools.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 9. `equity.stock-monitoring`

- Canonical package: `skills/equity/stock-monitoring` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: monitor-engine-with-live-delivery-gap. Existing output: Monitor definition + event JSON. Model: —.
- Actual task inputs: ticker/Thesis 与监控变量; 触发条件、冷却期和通知渠道; 数据源与检查频率.
- Promised outputs: 监控定义草案; 触发事件与证据; 运行/失败/取消记录.
- Manual GUI: Select watchlist/thesis; edit trigger, cadence, cooldown and channel; simulate supplied events; preview then separately confirm activation.
- Minimum useful rebuild: Evaluate explicit user-entered rules against an uploaded timestamped price/fact sequence; return fired/not-fired/insufficient-data events with evidence and an on-demand simulation log. Do not claim ongoing monitoring, scheduling or notification delivery.
- Optional broader roadmap (not required for the minimum): Package monitor engine in cloud scheduler/queue with auth, idempotent triggers, deduplication, cancellation, retry and delivery receipts.
- Current gap: No first-ten kernel. Fixture tests do not prove scheduled cloud execution or outbound delivery.
- Golden expectation: Reuse pinned monitor state-transition and cron-auth assertions; an unauthorized scheduled request is rejected; dry-run has zero notification side effects.
- Negative acceptance: Duplicate/replayed event does not notify twice; disabled/cancelled monitor cannot run.
- Source entrypoints: `src/lib/research/monitor.ts`, `src/app/api/research/theses/monitor-all/route.ts`, `src/app/api/cron/alerts/quotes/route.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 10. `research.company-onepager`

- Canonical package: `skills/research/company-onepager` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: bounded-document-assembler. Existing output: Model JSON/HTML; upstream synthetic DOCX rendered. Model: company-onepager.
- Actual task inputs: 公司/ticker 与受众; 研究截止日与材料; 一页版式或品牌模板.
- Promised outputs: 公司一页纸; 来源脚注/链接; 数据缺口与研究截止日.
- Manual GUI: Company, audience, cutoff and source uploads; edit four key metrics, two valuation facts, catalysts and risks; preview one page.
- Minimum useful rebuild: Extract facts and synthesize a concise company brief from a supplied packet, with key metrics, catalysts, risks and gaps tied to locators; generate a readable one-page HTML/print view. User must not have to write the finished summary first.
- Optional broader roadmap (not required for the minimum): Resolve/retrieve company evidence and synthesize concise draft; bind valuation to authorized kernel results; generate cloud DOCX/PDF with one-page render checks.
- Current gap: Caller provides the finished summary/metrics/catalysts; no autonomous research or independent source verification; Model has no native DOCX.
- Golden expectation: Demo Photon Systems/DEMO => company-onepager, page_limit 1, draft; five unique fixture source IDs; empty valuation => unavailable with gap retained.
- Negative acceptance: Unsourced metric or four catalysts exceeds contract; actual rendered document must remain one legible page.
- Source entrypoints: `src/lib/research/onepager-contract.ts`, `scripts/generate_research_onepager.py`, `src/lib/research/fixtures/company-onepager-demo.json`, `src/lib/agent/methods/company-diligence.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 11. `research.industry-onepager`

- Canonical package: `skills/research/industry-onepager` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: bounded-document-assembler. Existing output: Structured JSON; synthetic DOCX rendered. Model: —.
- Actual task inputs: 行业/地区/期间边界; 产业链与市场数据; 受众和一页模板.
- Promised outputs: 行业一页纸; 产业链与关键数字图表; 来源、口径和待核实项.
- Manual GUI: Industry definition/geography/period plus source uploads; edit market facts and chain nodes; preview one page.
- Minimum useful rebuild: From a scoped supplied industry packet, derive a concise market/chain overview and key numeric comparisons with citations and gaps; create a one-page HTML/print view. Scope and economics must be analyzed, not only laid out.
- Optional broader roadmap (not required for the minimum): Collect scoped market-size/chain evidence and synthesize concise overview; reuse onepager generator with cloud renderer.
- Current gap: No first-ten kernel; source-backed caller prose organizer, not completed industry research.
- Golden expectation: Fixture preserves upstream/midstream/downstream tiers, Global demo market/FY2026E boundary, draft, page_limit 1 and no recommendations.
- Negative acceptance: Out-of-bound market period, orphan source ID or over-budget tracker sections must fail.
- Source entrypoints: `src/lib/research/onepager-contract.ts`, `scripts/generate_research_onepager.py`, `src/lib/research/fixtures/industry-onepager-demo.json`, `src/lib/agent/methods/industry-chain.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 12. `research.company-deep-report`

- Canonical package: `skills/research/company-deep-report` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: agent-method-plus-shape-gate. Existing output: Markdown + trailing JSON. Model: —.
- Actual task inputs: 公司/ticker、研究问题和截止日; 公告/财务/市场与产业链材料; 报告模板与受众.
- Promised outputs: 公司深度研究报告; 估值/关键变量与反证; 来源、版本和开放问题.
- Manual GUI: Company, research question, audience and cutoff; source checklist; review business, financials, valuation and counterevidence sections.
- Minimum useful rebuild: Use a supplied company packet to produce substantive sections on business/economics, financial performance, governance/risks, valuation assumptions and counterevidence; bind material claims to locators and compute applicable ratios. Section-count compliance alone is insufficient.
- Optional broader roadmap (not required for the minimum): Cloud company-diligence workflow with reproducible evidence packet, deterministic valuation links, claim audit and native document delivery.
- Current gap: Shares company-diligence/deepdive machinery with other skills; current archive gate counts sections and validates summary fields, not research completeness.
- Golden expectation: company-diligence requires seven ordered sections, ticker/name/canonical_name/one_line/disclaimer/unverified and forbids rating.
- Negative acceptance: Require contradictory evidence and unsupported-claim rejection; a generic seven-heading report is not a pass.
- Source entrypoints: `src/lib/agent/methods/company-diligence.ts`, `src/lib/agent/methods/hiphon-pm-deepdive.ts`, `src/lib/agent/methods/report-contract.ts`, `skills/stock-research-superpower/references/workflow-a-single-stock-book.md`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 13. `research.industry-deep-report`

- Canonical package: `skills/research/industry-deep-report` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: agent-method-plus-shape-gate. Existing output: Markdown + trailing JSON. Model: —.
- Actual task inputs: 行业/主题、地区和时间窗口; 公开行业与公司材料; 需重点回答的问题.
- Promised outputs: 行业深度研究报告; 产业链节点/公司/证据矩阵; 高频指标、风险和来源.
- Manual GUI: Industry/geography/window and questions; inspect source coverage, chain map, supply-demand table and company exposures.
- Minimum useful rebuild: Analyze a scoped supplied industry packet into supply-demand drivers, chain economics, company exposure comparisons, risks and unanswered questions; calculate comparisons where facts permit and support causal hypotheses with evidence and caveats.
- Optional broader roadmap (not required for the minimum): Cloud industry-chain research, scoped market evidence, accounting-comparable company matrix and citations with cutoff enforcement.
- Current gap: Five-section/segment-schema validator alone does not verify market size, economics, exposure or completeness.
- Golden expectation: industry-chain-diligence requires five ordered sections and tiered segment/leader metadata with one trailing JSON.
- Negative acceptance: Unsupported leader lists and mismatched industry definitions fail semantic evaluation despite valid JSON.
- Source entrypoints: `src/lib/agent/methods/industry-chain.ts`, `src/lib/agent/methods/report-contract.ts`, `skills/stock-research-superpower/references/workflow-b-industry-to-stocks.md`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 14. `research.initiating-coverage`

- Canonical package: `skills/research/initiating-coverage` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: caller-evidence-organizer-with-approval-gate. Existing output: Structured JSON draft + publication state. Model: —.
- Actual task inputs: 公司/ticker 与覆盖截止日; 历史财务、行业和估值材料; 预测假设、审阅人与报告模板.
- Promised outputs: 首次覆盖报告草稿; 预测/估值与情景; Thesis 基线和监控变量.
- Manual GUI: Company/cutoff; upload historical financials; choose forecast/valuation runs; define thesis baseline and named reviewer.
- Minimum useful rebuild: Compose supplied historical facts, explicit forecast/valuation assumptions and source evidence into a substantive initiation draft with historical/forecast separation, scenarios and falsifiable thesis baseline; retain a pending human-review state without publication.
- Optional broader roadmap (not required for the minimum): Compose research, three statements and DCF outputs; draft a complete initiation report; record authenticated human review separately from publishing.
- Current gap: Current contract validates and returns supplied historical/forecast/scenario content; no research production or native document export proven.
- Golden expectation: Fixture keeps historical A periods separate from forecast E periods and bear/base/bull values 12/18/24; starts draft/pending. Named approval => approved-for-publication, never published.
- Negative acceptance: Anonymous reviewer and forecast values in historical periods fail; client-provided reviewer text is not authorization.
- Source entrypoints: `src/lib/research/publication-contract.ts`, `src/lib/agent/methods/company-diligence.ts`, `src/lib/research/theses.ts`, `src/lib/dcf/engine.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 15. `research.company-update`

- Canonical package: `skills/research/company-update` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: deterministic-snapshot-diff. Existing output: JSON/HTML. Model: company-update.
- Actual task inputs: 既有 Thesis/报告版本; 新增来源与事件窗口; 当前模型、监控与研究截止日.
- Promised outputs: 公司跟踪报告; 新旧证据/假设/结论差异; Thesis 与监控修改草案.
- Manual GUI: Select owned retained baseline; upload new filings/events or current facts; inspect changed/added/removed/incomparable evidence and proposed thesis edits.
- Minimum useful rebuild: Compare an owned retained baseline with a new supplied source packet, calculate added/changed/removed/incomparable facts and synthesize evidence-backed thesis implications; propose but do not apply thesis or monitor changes.
- Optional broader roadmap (not required for the minimum): Cloud ingest incremental sources, compare immutable baseline and run explanatory research; keep thesis/monitor modifications as separately approved drafts.
- Current gap: Only supplied metric snapshots; no actual source ingestion/synthesis or thesis/monitor mutation. Valuable lineage infrastructure should be reused.
- Golden expectation: Existing tests preserve both version IDs/source lineage for changed and added metrics; removed metric retains old evidence; exact replay hashes match.
- Negative acceptance: Unit/basis changes are incomparable; duplicates or unsourced facts fail; unauthorized/cyclic/deep baselines are refused.
- Source entrypoints: `src/lib/research/update-contract.ts`, `src/lib/research/sources.ts`, `src/lib/research/theses.ts`, `src/lib/research/monitor.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 16. `research.industry-commentary`

- Canonical package: `skills/research/industry-commentary` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: caller-evidence-organizer. Existing output: Structured impact-chain JSON. Model: —.
- Actual task inputs: 行业事件与时间窗; 既有产业链基线; 公司/价格/政策证据.
- Promised outputs: 行业点评; 影响链与公司观察表; 反例、风险和跟踪指标.
- Manual GUI: Choose industry baseline and event window; upload event; inspect fact/inference edges and affected-company evidence.
- Minimum useful rebuild: Analyze a supplied event plus industry baseline into sourced fact/inference transmission edges, affected-company observations and counterexamples; distinguish direct disclosed impact from inferred economic effects rather than asking the user to author all edges.
- Optional broader roadmap (not required for the minimum): Collect official event and industry/company exposure evidence; build and audit transmission argument before drafting commentary.
- Current gap: Graph validates supplied edges and classifies them; does not discover or substantiate economic transmission.
- Golden expectation: industry-chain-v3 baseline remains; edge-fact and edge-inference separate; market return -0.04 remains non-causal; no recommendations.
- Negative acceptance: Unsourced event/edge or empty rationale fails; coincident return cannot prove impact.
- Source entrypoints: `src/lib/research/analysis-contract.ts`, `src/lib/agent/methods/industry-chain.ts`, `src/lib/research/sources.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 17. `research.earnings-commentary`

- Canonical package: `skills/research/earnings-commentary` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: deterministic-bridge-plus-thesis-gap. Existing output: Structured earnings-bridge JSON. Model: —.
- Actual task inputs: 财报与业绩材料; 一致预期/公司指引/前值; 既有 Thesis 与模型.
- Promised outputs: 业绩财报点评; 实际/预期/前值桥; Thesis 影响和待核实项.
- Manual GUI: Select company/reporting period and prior thesis; upload results, guidance and prerelease consensus; review bridge then thesis impact.
- Minimum useful rebuild: Calculate actual/consensus/prior bridges from supplied releases and explain how the evidence changes or leaves unchanged a supplied prior thesis/model; keep guidance and consensus distinct and return an evidence-linked commentary.
- Optional broader roadmap (not required for the minimum): Reuse earnings bridge, add release/transcript ingestion and explicit prior-thesis change analysis; narrative and reviewed document distinct from arithmetic.
- Current gap: Different outcome from earnings-interpretation: must explain changed thesis/model, not duplicate bridge UI; no first-ten kernel for this skill.
- Golden expectation: Comparable sourced actual/estimate/prior produce deltas; lower-is-favorable metrics reverse surprise direction; absent consensus yields no invented beat/miss.
- Negative acceptance: Mismatched estimate period is incomparable; guidance is not relabeled as consensus.
- Source entrypoints: `src/lib/research/update-contract.ts`, `skills/earnings-research-book/SKILL.md`, `src/lib/research/theses.ts`, `src/lib/agent/tools.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 18. `research.event-commentary`

- Canonical package: `skills/research/event-commentary` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: caller-evidence-organizer. Existing output: Structured timeline JSON. Model: —.
- Actual task inputs: 事件公告/新闻和时间线; 公司基线、日历与行情; 既有 Thesis 与关注问题.
- Promised outputs: 公司事件点评; 事实/推断/情景矩阵; Thesis 影响与跟踪清单.
- Manual GUI: Company/event/cutoff plus source uploads; timeline editor with fact/inference labels and market-observation window.
- Minimum useful rebuild: From supplied event documents and baseline, construct a source-linked chronology and analyze plausible business/thesis scenarios and counterevidence; label inferences and coincident market moves non-causal.
- Optional broader roadmap (not required for the minimum): Cloud event retrieval and source contradiction checks; baseline-aware scenario commentary with explicit evidence-to-thesis links.
- Current gap: Chronological sorting and labels do not create event analysis; supplied statements are not independently confirmed.
- Golden expectation: Confirmed events sort chronologically with deterministic ID ties; inferences remain separate; market observations show causality not-established.
- Negative acceptance: Unsourced facts fail; later information excluded by cutoff; no event-return causal assertion without method.
- Source entrypoints: `src/lib/research/update-contract.ts`, `src/lib/brief/calendar.ts`, `src/lib/research/sources.ts`, `src/lib/research/memos.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 19. `research.value-chain-report`

- Canonical package: `skills/research/value-chain-report` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: agent-method-plus-shape-gate. Existing output: Markdown + trailing JSON. Model: —.
- Actual task inputs: 终端需求/主题和范围; 产业链、公司与来源材料; 地区、周期和关键问题.
- Promised outputs: 产业链专题报告; 节点-关系-公司-证据矩阵; 瓶颈 Thesis、反例和催化剂.
- Manual GUI: End demand/theme, geography, horizon and source packet; explore nodes/edges/bottlenecks/candidate exposures and falsifiers.
- Minimum useful rebuild: Derive a chain map from a supplied source packet, identify and compare evidenced constraints, explain company roles and strongest counterargument, and produce falsifiable bottleneck analysis. Merely copying user-filled nodes is insufficient.
- Optional broader roadmap (not required for the minimum): Cloud chain evidence graph with quantified flows where available, bottleneck claims and counterevidence; distinguish beneficiaries from actual executors.
- Current gap: Six-section gate and enum checks cannot substantiate chain relationships or bottleneck economics.
- Golden expectation: value-chain-report requires six ordered sections, tier/evidence enums, typed bottleneck, candidate role, thesis and nonempty invalidation.
- Negative acceptance: Unsupported candidate exposure and orphan graph edge fail evidence audit; empty invalidation fails existing gate.
- Source entrypoints: `src/lib/agent/methods/value-chain-report.ts`, `src/lib/agent/methods/report-contract.ts`, `src/lib/agent/methods/industry-chain.ts`, `src/lib/agent/methods/bottleneck-picker.ts`, `skills/ai-supply-chain-bottleneck-hunter/SKILL.md`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 20. `research.thematic-report`

- Canonical package: `skills/research/thematic-report` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: agent-method-plus-shape-gate. Existing output: Markdown + trailing JSON. Model: —.
- Actual task inputs: 主题、地区和投资期限; 产业链与公司暴露证据; 基准、催化剂和风险偏好.
- Promised outputs: 主题投资研究报告; 主题-链条-公司证据表; 情景、催化剂和证伪条件.
- Manual GUI: Theme, horizon, region and benchmark; review chain thesis, company exposure evidence, catalysts and scenarios.
- Minimum useful rebuild: Analyze a supplied theme/industry/company packet into a thesis, genuine exposure comparison, scenarios/catalysts and falsifiers; distinguish evidenced revenue/capex exposure from speculative optionality.
- Optional broader roadmap (not required for the minimum): Cloud thematic evidence collection and exposure normalization; trace each candidate to theme revenue/capex evidence and uncertainty.
- Current gap: Five-section bottleneck-picker contract validates candidate role/evidence symbols, not true thematic exposure or investment case.
- Golden expectation: stock-bottleneck-picker requires five ordered sections, candidates with allowed roles/evidence grades and nonempty thesis.
- Negative acceptance: Theme-name coincidence is insufficient exposure; speculative optionality cannot be presented as confirmed revenue.
- Source entrypoints: `src/lib/agent/methods/bottleneck-picker.ts`, `src/lib/agent/methods/report-contract.ts`, `skills/stock-bottleneck-picker/SKILL.md`, `skills/stock-research-superpower/references/workflow-b-industry-to-stocks.md`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 21. `research.policy-report`

- Canonical package: `skills/research/policy-report` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: caller-evidence-organizer. Existing output: Structured clause/version-diff JSON. Model: —.
- Actual task inputs: 官方政策文本与版本; 地区、行业和生效时间; 产业链/公司暴露与研究问题.
- Promised outputs: 政策专题报告; 条款-行业-公司影响矩阵; 版本、来源和待核实清单.
- Manual GUI: Upload/select official policy versions with issuer, jurisdiction, publication/effective dates; inspect clause diff and exposure matrix.
- Minimum useful rebuild: Compare supplied policy versions at clause locators, calculate added/removed/changed clauses and synthesize evidence-linked operational/company implications from supplied exposure facts; label source authenticity unverified unless independently established, and keep legal advice out of scope.
- Optional broader roadmap (not required for the minimum): Retrieve authoritative versions in cloud, verify content hashes/locators, analyze clause-to-industry/company exposure with named professional review when needed.
- Current gap: Pure clause diff verifies an authoritative_source boolean but cannot establish source authenticity; impact analysis and native report remain missing.
- Golden expectation: Fixture v1→v2: added §4.1, removed §3.1, changed §1.1; retain a×64/b×64 hashes; legal_interpretation not-provided, review required.
- Negative acceptance: Non-authoritative flag, missing locator and identical version fail; spoofed authoritative flag must fail cloud source verification.
- Source entrypoints: `src/lib/research/macro-policy-contract.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 22. `research.macro-report`

- Canonical package: `skills/research/macro-report` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: caller-evidence-organizer. Existing output: Structured indicators/scenarios JSON. Model: —.
- Actual task inputs: 官方宏观时序与 vintage; 地区、期间和资产范围; 政策事件与情景假设.
- Promised outputs: 宏观研究报告; vintage 数据与情景表; 资产传导、风险和监控清单.
- Manual GUI: Region/window/assets, vintage selection and source packet; edit scenario assumptions/probabilities and inspect transmission evidence.
- Minimum useful rebuild: Analyze supplied macro vintages and scenario assumptions into cross-indicator comparisons, evidence-linked outlook and conditional transmission hypotheses; distinguish arithmetic from analyst inference and return unavailable where coverage cannot support a conclusion.
- Optional broader roadmap (not required for the minimum): Use official cloud macro snapshots; synthesize cross-indicator interpretation with explicit forecast methodology and uncertainty.
- Current gap: Caller supplies scenarios and hypotheses; summing probabilities to 100 is not forecasting validation.
- Golden expectation: Initial 3/latest 3.1/revision .1 remain distinct; scenarios 70+30=100; transmission is analyst-inference/non-causal; insufficient evidence gives unavailable outlook.
- Negative acceptance: Mixed frequency/unit/seasonal basis fails; no directional conclusion when evidence insufficient.
- Source entrypoints: `src/lib/research/macro-policy-contract.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 23. `research.industry-strategy`

- Canonical package: `skills/research/industry-strategy` · catalog `0.1.1` draft · upstream reuse **composed**.
- Existing implementation: caller-evidence-organizer. Existing output: Structured research-priority/scenario JSON. Model: —.
- Actual task inputs: 行业深研基线; 市场/公司/估值与资金数据; 投资期限、基准和风险约束.
- Promised outputs: 行业投资策略报告; 子行业/角色比较表; 情景、风险预算和观察清单.
- Manual GUI: Industry baseline, horizon, benchmark and risk limits; compare subindustries, valuations, liquidity and scenarios.
- Minimum useful rebuild: From supplied industry/company/valuation evidence and user constraints, derive transparent comparative research priorities under an explicit scoring method, explain tradeoffs and scenarios, and show insufficient-evidence cases; no allocation or trade execution.
- Optional broader roadmap (not required for the minimum): Build evidence-based comparative scoring with documented methodology; output research priorities and human-reviewed strategy, not executable allocation.
- Current gap: Simply retains caller rankings and constraints; no implemented strategy derivation or portfolio optimization should be claimed.
- Golden expectation: Fixture priorities [1,2], scenario probabilities total 100, max theme 15 and human-only rebalance retained; insufficient evidence returns no ranking.
- Negative acceptance: Unsourced rankings and absent limits fail; never turn a research-priority number into target portfolio weight.
- Source entrypoints: `src/lib/research/publication-contract.ts`, `src/lib/agent/methods/industry-chain.ts`, `src/lib/portfolio/review.ts`, `src/lib/agent/tools.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 24. `research.diligence-report`

- Canonical package: `skills/research/diligence-report` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: agent-method-plus-shape-gate. Existing output: Markdown + trailing JSON; archive gate. Model: —.
- Actual task inputs: 目标公司与交易/研究范围; 材料清单和截止日; 问题树、审批与专业复核边界.
- Promised outputs: 尽职调查报告; 证据/问题/红旗矩阵; 补件与专业复核清单.
- Manual GUI: Target, transaction scope, cutoff and document room; issue tree, red-flag evidence and missing-document review.
- Minimum useful rebuild: Analyze a supplied document packet against an explicit issue tree, produce source-linked findings, contradictions, red flags and missing-document requests, and identify unresolved professional-review questions; do not treat seven headings as completed diligence.
- Optional broader roadmap (not required for the minimum): Cloud isolated document ingestion and company-diligence workflow; issue-level evidence, contradictions, missing items and professional-review routing.
- Current gap: Shares company-diligence seven-section format; archive success is not legal/accounting diligence completion.
- Golden expectation: Seven-section company-diligence schema forbids rating; archive gate refuses malformed result and exposes safe failure.
- Negative acceptance: Unreviewed legal/audit claim remains unresolved; malicious uploaded text never authorizes actions or exposes other tenants.
- Source entrypoints: `src/lib/agent/methods/company-diligence.ts`, `src/lib/agent/methods/report-contract.ts`, `src/lib/research/diligence.ts`, `src/lib/research/sources.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators; Existing approved hosted generation worker/model for substantive synthesis; if unavailable, report generation is blocked rather than replaced by template fill..
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 25. `finance.three-statement-forecast`

- Canonical package: `skills/finance/three-statement-forecast` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: deterministic-financial-model. Existing output: Model JSON/HTML; upstream synthetic XLSX recalculated/rendered. Model: three-statement.
- Actual task inputs: 历史三表与附注; 经营驱动、融资和会计假设; 预测期、币种、单位和情景.
- Promised outputs: 可编辑三表预测工作簿; 假设/来源/情景页; 平衡与现金勾稽检查页.
- Manual GUI: Historical statements upload; map accounts and basis; edit annual growth/margin/working-capital/capex/debt assumptions; compare scenarios and checks.
- Minimum useful rebuild: Use supplied historical statements and editable annual assumptions to run the existing real forecast engine, show all statements/scenarios and balance/cash checks, and save/export JSON or readable HTML under an explicitly non-XLSX versioned contract.
- Optional broader roadmap (not required for the minimum): Reuse bounded forecast arithmetic; add historical normalization and formula-preserving cloud workbook generator/recalculator with documented debt/cash policy.
- Current gap: Model lacks editable XLSX; annual bounded synthetic/supplied ledger only, not circular debt sweeps or accounting normalization.
- Golden expectation: Base first year revenue 110, NI 15.36, dividends 3.072, retained earnings 54.288; all balance/cash checks zero. Bear revenue 85, NI -9.25, debt 30.
- Negative acceptance: Unbalanced actuals, missing sources or margin 1.2 fail; negative cash is visible, never hidden by plug.
- Source entrypoints: `src/lib/finance/model-contract.ts`, `scripts/generate_f4_finance_workbook.mjs`, `scripts/verify_f4_finance_workbook.mjs`, `src/lib/finance/fixtures/three-statement-demo.json`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 26. `equity.dcf-workbook`

- Canonical package: `skills/equity/dcf-workbook` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: deterministic-financial-model. Existing output: Structured DCF + seven-sheet XLSX. Model: —.
- Actual task inputs: ticker、历史财务和估值日; 预测、WACC、终值与股本假设; 币种、单位和情景.
- Promised outputs: DCF 估值结果/工作簿; 假设、估值桥与敏感性; 来源、校验和限制.
- Manual GUI: Company and valuation date; upload/retrieve normalized financials; edit forecast/WACC/terminal assumptions; valuation bridge, sensitivity and workbook preview.
- Minimum useful rebuild: Use supplied normalized historical/forecast inputs and explicit discount/terminal assumptions with computeComposite; show forecast, valuation bridge, sensitivity and checks in an editable web workbench with JSON/HTML export. Clearly label native XLSX unavailable unless separately implemented.
- Optional broader roadmap (not required for the minimum): Reuse pinned DCF assemble/engine/workbook with cloud financial adapters and XLSX render/recalculation worker; verify existing Model valuation app separately.
- Current gap: Not among first ten finance kernels; pre-existing Model DCF/valuation app is adjacent infrastructure, not proof of this exact contract.
- Golden expectation: Cover, Assumptions, Forecast, Valuation, Sensitivity, Checks, Sources; sourced blue inputs and forecast/valuation formulas; EV = PV explicit + PV terminal.
- Negative acceptance: WACC <= terminal growth sensitivity cell is null with reason, never fake zero; cached XLSX values must agree with independent arithmetic.
- Source entrypoints: `src/lib/dcf/engine.ts`, `src/lib/dcf/assemble.ts`, `src/lib/dcf/workbook.ts`, `src/app/api/dcf/[ticker]/route.ts`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 27. `equity.trading-comps`

- Canonical package: `skills/equity/trading-comps` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: deterministic-financial-model. Existing output: Model JSON/CSV; upstream synthetic XLSX recalculated/rendered. Model: trading-comps.
- Actual task inputs: 目标公司与估值日; 候选可比及财务/市场数据; 倍数、币种和归一化规则.
- Promised outputs: 可比公司估值工作簿; 可比选择/排除与归一化表; 倍数统计和隐含估值桥.
- Manual GUI: Target, valuation date, peer CSV/provider search; inclusion/exclusion and LTM/NTM bridge table; statistics plus target-metric application.
- Minimum useful rebuild: Compute sourced peer EV/multiples and exclusion statistics from supplied rows; optionally apply an explicitly chosen multiple range to supplied target metrics with a reconciled EV-to-equity bridge. The minimum may remain peer-distribution analysis if version/name/limitations disclose that narrower outcome.
- Optional broader roadmap (not required for the minimum): Reuse peer arithmetic/quantiles; add cloud market/fundamental normalization, explicit comparability judgment, target EV/equity bridge and editable XLSX.
- Current gap: Current Model computes supplied peer distributions only; broad contract promises target implied valuation and native workbook that current evidence explicitly excludes.
- Golden expectation: AAA EV115, EV/EBITDA5.75; BBB EV160/multiple10; CCC EV197/multiple197/26; median7.576923..., p25 6.663461..., p75 8.788461....
- Negative acceptance: Missing bridge/basis/source or invalid denominator excludes peer with reason; no automatic currency pooling or debt imputation.
- Source entrypoints: `src/lib/finance/model-contract.ts`, `scripts/generate_f4_finance_workbook.mjs`, `scripts/verify_f4_finance_workbook.mjs`, `src/lib/finance/fixtures/trading-comps-demo.json`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 28. `equity.transaction-comps`

- Canonical package: `skills/equity/transaction-comps` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: deterministic-financial-model. Existing output: Model JSON/CSV/HTML; upstream synthetic XLSX recalculated/rendered. Model: portfolio-review.
- Actual task inputs: 目标公司与估值日; 候选交易公告/条款/财务数据; 样本筛选和归一化规则.
- Promised outputs: 先例交易估值工作簿; 交易样本与条款来源表; 倍数统计、调整和隐含估值.
- Manual GUI: Target/date and transaction documents/CSV; edit deal dates, control, consideration, debt/cash and financial basis; inspect exclusions and valuation bridge.
- Minimum useful rebuild: Calculate EV/multiples/premiums from supplied deal terms, preserve control/stake assumptions and exclusions, and explain comparability limits. Target valuation is an explicitly scoped extension or requires supplied target metrics, never a data-provider prerequisite.
- Optional broader roadmap (not required for the minimum): Add cloud official deal-term ingestion and approved normalization, explicit full-equity-vs-stake basis, target implied valuation and native XLSX.
- Current gap: Supplied deal EV/multiples only; no deal database, FX/cycle normalization or target valuation. No implicit stake gross-up.
- Golden expectation: Deal A EV530/EBITDA13.25/premium.25; B EV310/EBITDA10.333333...; C EV440/EBITDA12.222222...; median12.222222..., X/Y excluded.
- Negative acceptance: Missing official sources/dates/control fails; partial stake must not be silently treated as 100% equity value.
- Source entrypoints: `src/lib/finance/model-contract.ts`, `scripts/generate_f4_finance_workbook.mjs`, `scripts/verify_f4_finance_workbook.mjs`, `src/lib/finance/fixtures/transaction-comps-demo.json`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.

### 29. `finance.sensitivity-analysis`

- Canonical package: `skills/finance/sensitivity-analysis` · catalog `0.1.1` draft · upstream reuse **native**.
- Existing implementation: deterministic-calculation-with-scope-gap. Existing output: DCF sensitivity JSON + workbook grid. Model: —.
- Actual task inputs: 确定性模型与基准输入; 待扰动变量、范围和步长; 输出指标和情景定义.
- Promised outputs: 敏感性矩阵/图表; 情景比较与关键驱动; 无效区域、公式和输入血缘.
- Manual GUI: Select a retained deterministic model run, output and two variables; edit ranges/steps; display baseline cell, invalid regions and scenario comparison.
- Minimum useful rebuild: Select a retained supplied-input DCF run and compute its supported WACC/growth grid through computeComposite, showing baseline agreement and invalid regions; label DCF-only coverage and defer generic model sensitivity.
- Optional broader roadmap (not required for the minimum): Reuse DCF sensitivity first; generalize only through typed model adapters with allowed variables and retained base-run lineage.
- Current gap: Catalog promises arbitrary deterministic-model perturbation; pinned evidence is DCF-only. No corresponding first-ten kernel.
- Golden expectation: Each valid cell uses same deterministic valuation arithmetic and EV identity; baseline cell equals base run; WACC<=growth yields null+reason.
- Negative acceptance: Unsupported variable, excessive grid, stale/unauthorized base and invalid Gordon-growth region fail explicitly.
- Source entrypoints: `src/lib/dcf/engine.ts`, `src/lib/dcf/workbook.ts`, `skills/dcf-valuation/SKILL.md`.
- Minimum cloud services: Existing approved cloud application/compute runtime; package reviewed source at build time; Tenant-scoped retained run/source/artifact storage; uploaded evidence with immutable content hash and locators.
- Original-contract fidelity: retain the declared promises and current gaps above; version/label the bounded supplied-source outcome and supported formats explicitly. Live feeds, account connections, native office exports and recurring delivery are optional extensions, not minimum acceptance.


## Minimal implementation bundles and remaining 19 reuse

Eight task/UI families in the inventory map to six source bundles below, but the minimum does not need all their provider-bound entrypoints. Existing first-ten kernels remain frozen; the smallest additional source subset for the remaining nineteen is listed after the table.

| Bundle | Existing source | Reuse boundary |
|---|---|---|
| Security/market data | `securities/search.ts`, `data/kline/reliability.ts` | Identity and OHLCV retrieval; not analysis by itself. |
| Portfolio/review/monitor | `portfolio/{diagnosis,pnl,review}.ts`, `research/monitor.ts` | Arithmetic and monitor states; account/cloud scheduler integration remains separate. |
| Valuation models | `finance/model-contract.ts`, `dcf/{engine,assemble,workbook}.ts` | Three statements, comps, DCF and shared sensitivity arithmetic. |
| Research evidence contracts | `research/{update,analysis,onepager,publication}-contract.ts` | Diff/bridge/graph/document/approval checks; not a research engine. |
| Macro/policy contracts | `research/macro-policy-contract.ts` | Vintage arithmetic and clause/version comparisons; official retrieval and interpretation separate. |
| Hosted research methods | `agent/methods/*.ts`, `report-contract.ts` | Reuse method plans and archive validators through a hosted bounded tool loop; method constants alone are prompts/configuration. |

A shared existing-cloud job/evidence/result layer serves all bundles. Do not build 29 workers or pretend six prompt files implement all 29 outcomes. Existing scripts `generate_research_onepager.py` and `generate_f4_finance_workbook.mjs` are optional native-export worker candidates, not required desktop runtime dependencies.

Minimum additional reuse for the remaining nineteen:

- `dcf/engine.ts` (`computeComposite`) plus required pure types/helpers: supplied-input DCF and sensitivity; omit `assembleAssumptions` live fetching. `buildDcfWorkbookSpec` is optional until native workbook support is offered.
- Pure functions from `research/update-contract.ts`, `analysis-contract.ts`, `onepager-contract.ts` and `publication-contract.ts`: earnings/event/industry commentary, industry onepager, initiating coverage and strategy. Reuse checks and arithmetic; add genuine source-packet synthesis rather than treating returned caller prose as analysis.
- `research/macro-policy-contract.ts`: supplied-vintage tracker, macro report and policy diff. No official-data connector required; source authenticity stays explicitly unverified.
- Relevant `AgentMethod` plans plus `validateAgentMethodReport`: six company/industry/chain/theme/diligence outcomes through one existing approved hosted synthesis path, with packet-grounding and semantic checks. The constants are method references, not standalone engines.
- For candlesticks, reuse pure range/metadata types from `chart/kline.ts` and implement/test explicit uploaded-OHLCV analytics. For stock monitoring, add a bounded on-demand uploaded-series evaluator; do not import database/scheduler-bound monitor calls merely to simulate a rule. Neither requires `resolveKline` providers or recurring `monitorAllTheses` execution.

Each remaining-nineteen row in the JSON now contains `minimum_meaningful_rebuild`, `optional_extensions` and `original_contract_fidelity`. The per-skill entries above specify actual analytics and the minimum cloud path separately from the broader roadmap.

| Remaining skill outside first ten | Actual callable/configuration reuse | What this proves |
|---|---|---|
| `equity.stock-analysis` | `HIPHON_PM_DEEPDIVE (AgentMethod configuration, not standalone engine)`, `validateAgentMethodReport` | Agent configuration + validator; requires hosted tool loop and evidence pipeline |
| `equity.candlestick-analysis` | `resolveKline`, `klineProviderRoute`, `parseKlineRange`, `klineRangeAvailability` | Reusable calculation/data/monitor function; cloud integration and outcome gaps remain |
| `finance.macro-tracker` | `buildMacroVintageTracker` | Pure evidence organizer; requires actual analysis/evidence generation |
| `equity.stock-monitoring` | `monitorThesis`, `monitorAllTheses`, `listPendingAlerts`, `adjudicateAlert` | Reusable calculation/data/monitor function; cloud integration and outcome gaps remain |
| `research.industry-onepager` | `buildIndustryOnePager` | Reusable calculation/data/monitor function; cloud integration and outcome gaps remain |
| `research.company-deep-report` | `COMPANY_DILIGENCE (AgentMethod configuration)`, `HIPHON_PM_DEEPDIVE (AgentMethod configuration)`, `validateAgentMethodReport` | Agent configuration + validator; requires hosted tool loop and evidence pipeline |
| `research.industry-deep-report` | `INDUSTRY_CHAIN (AgentMethod configuration)`, `validateAgentMethodReport` | Agent configuration + validator; requires hosted tool loop and evidence pipeline |
| `research.initiating-coverage` | `buildInitiatingCoverage`, `approveInitiatingCoverage` | Pure evidence organizer; requires actual analysis/evidence generation |
| `research.industry-commentary` | `buildIndustryImpactCommentary` | Pure evidence organizer; requires actual analysis/evidence generation |
| `research.earnings-commentary` | `buildEarningsCommentaryBridge` | Reusable calculation/data/monitor function; cloud integration and outcome gaps remain |
| `research.event-commentary` | `buildEventCommentaryTimeline` | Pure evidence organizer; requires actual analysis/evidence generation |
| `research.value-chain-report` | `VALUE_CHAIN_REPORT (AgentMethod configuration)`, `validateAgentMethodReport` | Agent configuration + validator; requires hosted tool loop and evidence pipeline |
| `research.thematic-report` | `BOTTLENECK_PICKER (AgentMethod configuration)`, `validateAgentMethodReport` | Agent configuration + validator; requires hosted tool loop and evidence pipeline |
| `research.policy-report` | `buildPolicyReport` | Pure evidence organizer; requires actual analysis/evidence generation |
| `research.macro-report` | `buildMacroReport` | Pure evidence organizer; requires actual analysis/evidence generation |
| `research.industry-strategy` | `buildIndustryStrategy` | Pure evidence organizer; requires actual analysis/evidence generation |
| `research.diligence-report` | `COMPANY_DILIGENCE (AgentMethod configuration)`, `validateAgentMethodReport` | Agent configuration + validator; requires hosted tool loop and evidence pipeline |
| `equity.dcf-workbook` | `assembleAssumptions`, `mergeAssumptions`, `computeComposite`, `buildDcfWorkbookSpec` | Reusable calculation/data/monitor function; cloud integration and outcome gaps remain |
| `finance.sensitivity-analysis` | `computeComposite (returns sensitivity; buildSensitivity is private)`, `buildDcfWorkbookSpec` | Reusable calculation/data/monitor function; cloud integration and outcome gaps remain |

Every first-ten row also has an exact `upstream_reuse.actual_symbols` list in the JSON. Notably `computeComposite` returns DCF sensitivity; `buildSensitivity` is private, so avoid a second independent grid implementation.

## Fable challenge reconciliation

The independent first Fable review (`osstack-evidence/finance-lab-v2/round1-claude.json`) was a challenge based on supplied observations, not an execution result. Its strongest recommendations align with this audit: explicit capability tiers, asynchronous research jobs, cloud-host verification, immutable run/evidence records and source-grounded outputs. Several possible first-ten defects were hypotheses; the inspected Model goldens already cover negative/missing denominators, separate currency buckets, basis mismatch, CSV injection and saved-run integrity. Preserve those tests rather than assuming they are absent. Source-number matching alone is insufficient: a source can contain the number while referring to a different entity, period, unit or claim.

## Sequencing and blockers

1. Choose explicit bounded supplied-source contracts and recommendation policy; expose data-search/comps/artifact fidelity gaps without mutating existing contracts silently.
2. Use existing approved cloud runtime/storage and source-packet handling with the shared manual-test shell; preserve frozen ten-kernel behavior.
3. Deliver actual calculation outcomes and readable supported-format exports, with independent arithmetic goldens.
4. Build company/earnings then industry/macro/policy synthesis over supplied packets; verify analytical usefulness, not just report structure.
5. Provide on-demand monitoring simulation. Consider live providers, recurring scheduling/delivery and native Office exports only as separately chosen extensions.

Minimum unresolved dependencies: access to the existing approved cloud runtime/storage and hosted synthesis capability where needed; a permitted supplied test corpus; analytical scope/recommendation policy; semantic-golden review; and staging/deployment authority for actual cloud verification. New brokerage access, live-data subscriptions, recurring schedulers and native Office workers are not minimum blockers. They need additional decisions only if those optional features are selected. Original broad-contract completion and any commercial release remain separate claims requiring their own evidence and clearance.

Audit verification: inventory contains exactly 29 unique IDs; all 29 canonical packages and all mapped source entrypoints exist; exactly ten rows map to the existing Model first-ten kernels; each row has concrete UI/work/golden/negative/cloud requirements. No runtime code, package versions, provider settings or production state changed by this audit.
