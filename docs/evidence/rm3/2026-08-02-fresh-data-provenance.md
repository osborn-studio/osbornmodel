# Fresh-data provenance and degradation — 2026-08-02

Scope: every DCF fresh-data attempt must be distinguishable, durable, and visible to the user. An empty array is no longer treated as proof that the search path worked.

## Delivered contract

- `fresh`, `empty`, and `degraded` are separate states. `empty` means the provider completed successfully with no safe sources; `degraded` means search was unavailable or failed.
- Every attempt records entity, normalized query and fields, provider, stable status/reason, sanitized facts and HTTP(S) sources, actor ownership when available, and start/completion timestamps in `fresh_data_runs`.
- Provider exceptions and raw error text are never stored or returned. Degradation reasons are stable allowlisted codes.
- DCF generation persists the provenance row before returning the valuation. If persistence fails, the endpoint returns `503 PROVENANCE_PERSIST_FAILED` and does not deliver an untraceable valuation.
- The Portal receives the persisted evidence ID with the DCF result. It renders success, successful-empty, and degraded states explicitly; degraded/empty results tell the user that the valuation still exists but requires manual review.
- Deterministic recomputation preserves the original fresh-data evidence instead of implying that a new search occurred.

## Compatibility and rollback

The SQLite change is additive: one new table plus entity/time and owner/time indexes. Rolling back the application leaves those rows untouched, and the prior binary ignores the table. Do not drop `fresh_data_runs` during the rollback window.

Retention is indefinite for this closeout stage: there is no automatic purge, because deleting evidence would sever a returned DCF evidence ID. RM-3B migration must copy these rows and preserve IDs before any SQLite retirement.

## Acceptance

Contract tests cover success, successful-empty, provider failure, missing provider, unsafe URL rejection, raw-error redaction, persistence across process reopen, actor attribution, and fail-closed persistence errors. Real desktop and mobile Chromium tests verify the explicit degraded message and evidence ID, including the pre-hydration input guard discovered during acceptance.
