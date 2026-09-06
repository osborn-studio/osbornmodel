# Three-statement release 1.0.0

Verified exact local source repository `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2` HEAD = `49c72dd654204251a38de06cdd85e84dde2b287d`. Extraction used `git show <commit>:<file>`, never working-tree file contents. Source MIT notice is retained verbatim in LICENSE. This is an internal vendored release, not a claim about a public upstream release.

Source blob SHA-256:
- `src/lib/finance/model-contract.ts`: `bb8252dee4f4b53f5d900ee413f4c1846d4956d4e1180ab91137552a4b79c427`
- `src/lib/finance/model-contract.test.ts`: `603c74c13b1416a44fdfad816bf7f9323efce656ef259e9cd372b1d7d678419a`
- `src/lib/finance/fixtures/three-statement-demo.json`: `750879a1ec64aaa143a3e16eaf0e5052fb2859bcd9e973f81dde198b0ecf8cd3`
- `LICENSE`: `e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48`

`upstream.ts` contains only FinanceModelContractError, ThreeStatement actual/driver/input/output interfaces, requireText/requireFinite/requireSourceIds/requireRatio/round helpers and buildThreeStatementForecast. These blocks are unmodified. Relevant upstream tests are extracted to tests/three-statement/upstream.test.ts with import paths changed. `fixture.json` is byte-identical, including USDm, synthetic source IDs, dates and fixture_scope. No Alpha, other finance kernels, workbook generator or desktop libraries are copied.

Portal-owned index.ts adds strict boundary schemas, explicit scale decoding, independent statement audits and escaped HTML. runtime.ts binds the F0 run store, owner history and immutable evidence. Source dates remain per source; run asOf is explicitly the latest supplied source date. A bare three-letter currency denotes units, `m` millions, `bn` billions. No missing opening balance, currency or source is defaulted. The scenario is required at the portal boundary and only labels caller-supplied drivers.

The manifest hashes ordered filename + NUL + raw bytes + NUL for each listed file. The additive 0023 release and artifact tests pin that digest. Existing migration bytes are unchanged. All runtime imports are relative or declared portal dependencies. No runtime/build/test reads the source checkout. Python rational golden reference is test provenance only and is not a build dependency.

Pinned model limitations: annual FY periods; 365-day working-capital convention; no interest expense, FX conversion, equity issuance or automatic funding. Negative cash is visible as a funding shortfall. Source locators are displayed as escaped text, never fetched. Binary floating arithmetic is retained; independent absolute tolerance is 1e-9, bounded input/output monetary magnitude 1e9 in the supplied unit. The kernel can return ERROR at numerical extremes; such outputs cannot be saved successfully or exported.
