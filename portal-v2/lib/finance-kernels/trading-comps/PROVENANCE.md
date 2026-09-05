# Internal provenance — F1

Source repository: `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2`

Pinned commit: `49c72dd654204251a38de06cdd85e84dde2b287d`. Verified HEAD equals this commit and working tree is clean on 2026-09-05. Extraction uses `git show` against the commit, never mutable working files.

MIT permission and copyright notice retained in LICENSE. User explicitly authorized this internal extraction. No external Hub publication or cloud CI validation is claimed.

Only TradingPeerInput/TradingCompsInput, their validation helpers, percentile/distribution and buildTradingComps, the trading fixture and four trading tests were extracted. No Alpha UI, providers, private data, desktop dependencies or other finance kernels. Upstream has zero imports; adapter uses the portal’s declared Zod dependency.

Source SHA-256:
- `src/lib/finance/model-contract.ts`: `bb8252dee4f4b53f5d900ee413f4c1846d4956d4e1180ab91137552a4b79c427`
- `src/lib/finance/model-contract.test.ts`: `603c74c13b1416a44fdfad816bf7f9323efce656ef259e9cd372b1d7d678419a`
- `src/lib/finance/fixtures/trading-comps-demo.json`: `b037dbd0b3c43c84f0ecf0d3e99832adb7d978a2395af24ed946ecfda125e9ed`
- `LICENSE`: `e810e45844a8e38c14c3098b2f086b5a9a10843bc0745e06982215724335dc48`

Adapter changes: separate ISO currency/unit; bounded strict schema and CSV (including upstream ticker/period length limits); explicit whole-peer exclusions for missing bridge/metadata, incompatible currency/unit/date/period, and EBITDA/revenue/share counts below 0.000001; no FX or imputation. Statistics use upstream linear interpolation at (n−1)p, median p=0.5; unrounded ratios enter statistics, round only displayed/exported results. Independent reference arithmetic is in GOLDEN.md.

Reverification in the finishing attempt: all eleven extracted TypeScript declarations
were compared by AST declaration text to `git show` at the pin and matched exactly.
Fixture and LICENSE bytes matched exactly. Source tree was clean. Artifact digest
in manifest.json hashes each listed filename, NUL, file bytes, NUL in list order;
the additive migration pins the same digest. No runtime/build import reads the
local source path. Existing GitHub CI performs `npm ci`, build and tests on Ubuntu
with Node 22.23.1; a successful remote run remains to be observed after merge.
