# Fable 5.1 design consultation

The design consultation used the actual `claude-fable-5-1` model. Claude Design product tooling is unavailable in this environment; no Claude Design output is claimed. The complete response is retained in the local task evidence directory.

## Adopted

- OsbornModel is a human-facing skill playground; OsbornHub handles discovery and distribution outside this product.
- One discovery page, one application frame, one account/history navigation. Each executable skill has exactly one directory destination.
- Describe tasks, inputs and outputs instead of packaging scores, CLI commands and contract metadata.
- Warm paper, ink text, restrained green, readable tables, visible permissions, and progressive input/run/result flows.
- Finance skill workspaces use their existing controls and engines. Earnings quality is a mode of earnings interpretation.
- Held capabilities remain non-executable. Browser-only and non-retained outputs explicitly describe where their data lives.

## Verified implementation decisions

The directory has 51 distinct capabilities: 22 bespoke applications and 29 Finance capabilities. The old composite valuation landing is a category filter, not a duplicate executable capability. Production currently exposes 37; 14 research candidates remain held.

The bespoke application paths remain canonical to preserve their published model handoff contracts. Finance skills use `/playground/[skillId]`; old query routes preserve valid skill/run links. `HUB_ROUTE` and the engine registries remain compatibility and computation contracts; the experience registry is the only user-facing directory.

Standard earnings interpretation and earnings quality use different input and retention contracts. They share navigation, but their samples, results and storage claims are not merged. The quality mode keeps its exact released calculation kernel and independent reference fixtures.

Drafts are retained only in the authenticated frame's React memory across SPA navigation. No new database, localStorage, cookie, or provider is introduced. Refreshing or closing the document still warns about unsaved input. Opening a saved-run URL always reads that run from the server instead of restoring an unrelated draft.

## Final review follow-up

A second targeted Fable 5.1 code review confirmed authorization parity and latest-operation retry handling. Its search-input concern was addressed with urgent local text state; URL synchronization ignores stale transition renders by checking the current browser URL. Filters no longer depend on URLSearchParams.size. Failed saved-run reads also leave an existing tab draft intact.
