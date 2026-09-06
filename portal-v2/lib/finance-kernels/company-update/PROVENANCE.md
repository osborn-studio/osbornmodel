# Company update 1.0.0 provenance and contract

Extraction source: `/Volumes/AIMATE_WORK/Developer/CodeX/stock-monitor-dcf-f2`, verified with `git rev-parse HEAD` as `49c72dd654204251a38de06cdd85e84dde2b287d`. Extraction read the commit object with `git show`, not mutable working-tree files. This path is acquisition evidence only; no application code reads it.

`upstream.ts` is the exact prefix of `src/lib/research/update-contract.ts` before `export type ComparisonStatus`. It retains only the company-update function, its validation/numeric helpers, `SourcedObservation`, `VersionedResearchSnapshot` and associated delta types. The four relevant upstream tests and their inline fixture vectors are in `tests/company-update/upstream.test.ts`; earnings and timeline contracts/tests were excluded. `LICENSE` is the exact MIT notice from this commit (2026 Stock Monitor Contributors). No monitoring, provider, agent, Supabase, Alpha or other research source was extracted.

The upstream extraction SHA-256 is `7a7f8e708251df69d62ab6c0fa2487d68b2712e351f857179f27c79f632e3a99`. `manifest.json` pins the extraction and the complete host adapter. Release digest uses SHA-256 over each ordered `filename + NUL + raw bytes + NUL` in `manifest.files`. Migration 0026 and its byte-integrity test pin this same digest.

## Host input and comparison semantics

The sole upload/save input is `{baselineRunId, current}`. `current` has version_id, as_of, metrics, sources, evidence, assumptions and thesis. A metric observation adds mandatory currency and locator to the upstream sourced observation. Each note has key, text, source_document_ids and locator. Sources have id, title and locator. Unknown nested fields, unregistered sources, duplicate keys/ids, unsafe control/bidi characters, nonfinite numbers and future/invalid dates are rejected. There is no URL fetching or provider resolution.

Request stream maximum: 65,536 bytes, including the action envelope. Collections: 64 metrics, 32 sources, 32 of each note kind, 8 source ids per item. Dates are calendar dates no later than current UTC date. New snapshot as-of must be strictly after baseline as-of; version ids must differ. Lineage depth is at most 32. Removed/all-absent metrics remain valid; the F0 trial allows null aggregate currency and empty aggregate periods only for this skill because comparisons retain those dimensions per observation.

Unmodified upstream behavior compares only unit and basis, including cross-period arithmetic. The host adapter conservatively requires exact unit, basis, period **and currency** compatibility before any numeric delta. It does not convert currencies or measurement bases. Arithmetic is `current - previous`, with ratio `(current - previous) / abs(previous)`. Previous zero gives a null ratio and an explicit previous-zero marker; missing values remain unavailable. Overflow is rejected. Keys sort by ECMAScript default string ordering. Exact equality has no implicit materiality threshold. Added, removed, changed, incomparable and unchanged exhaust the metric key union. Source-only changes remain visible in old/new observations and registries, without a fabricated numeric change. Stale observation as-of dates produce visible gaps. Notes compare retained arrays exactly; source provenance is never inferred from prose.

## Baseline mapping

For a verified successful `research.company-onepager` / `finance-company-onepager` run, `key_metrics` and `valuation` map to:

- `onepager:key_metrics:` + `encodeURIComponent(label.normalize('NFC'))`
- `onepager:valuation:` + `encodeURIComponent(label.normalize('NFC'))`

The key never depends on array position. Unicode normalization collisions fail closed; the two category namespaces remain distinct. Changing a label intentionally becomes remove/add. Original pointers remain `run <UUID> /key_metrics/<index>/observation` or `/valuation/<index>/observation`, while original source document ids and the complete source registry remain visible. Values, units, periods, bases and as-of dates are copied, never calculated or invented. Currency is copied from the onepager's declared currency. Baseline version is `onepager:<run UUID>`. A onepager has no explicit update evidence/assumption/thesis collections, so these start empty; no narrative classification is inferred.

For a verified prior company-update, the baseline is exactly its saved `current` snapshot. The server recursively checks owner, success, skill/model, pinned versions, artifact/input/output/config/provenance/request hashes, retained envelopes, recomputed result and summary, and all ancestors. Persisted inputs retain baselineRunId and a server-created baseline `{runId, outputHash, snapshotDigest, snapshot}`. The digest is independently recomputed on every resolution. Browser attempts to submit that baseline object fail strict input parsing.

## Synthetic and no-change behavior

`fixture.json` supplies the deliberately synthetic revenue revision 125, version and date. Its source id and locator point at that fixture. The helper first saves the F2 synthetic onepager, then the linked F6 update. These are two explicit immutable F0 transactions; a failed update may leave a successful selectable baseline. The baseline key is a digest of the request key; retries recover either response loss without duplicate writes. The helper needs both update and onepager entitlements/flags. Upload, existing baseline selection and update replay need the exact update entitlement and all F0 flags.

Zero material metric/note changes renders `no-change` / “No material changes”. Zero new evidence notes explicitly renders “No new evidence”. Supplied thesis changes remain draft-only/human-review-required; monitor intent remains human-confirmation-required; trade action is always none. No thesis persistence, monitor creation, notification, recommendation, causal attribution or external action exists.
