# RM-3A HTTP and product controls — 2026-08-02

Scope: expose the already durable SQLite queue through authenticated HTTP and the Portal without weakening the queue contract in `ADR-RM-005`.

## Delivered contract

- Portal submissions generate a client-stable idempotency key and retain it after a network or 5xx failure.
- The backend namespaces that key to the authenticated Portal actor. Same key plus same payload returns the existing job; same key plus different payload returns `409 IDEMPOTENCY_CONFLICT`.
- Job list/detail responses expose only safe delivery metadata: state, attempts, maximum attempts, next run time, and whether cancellation is allowed. Queue payloads, raw keys, lease IDs, worker identities, and internal errors are never returned.
- Owners can read and cancel only their own new jobs. Administrators retain privileged operational scope. Legacy rows with no owner fail closed to owners and are accessible only to the service or an administrator until they are explicitly attributed.
- Cancellation is explicit and terminal. Cancelling a queued or leased entry invalidates any in-flight lease, changes the product job status to `cancelled`, and prevents stale worker writes.
- Delivery remains **at-least-once**, not exactly-once. The durable queue plus idempotent result upserts is the correctness boundary.

## Acceptance evidence

- Backend contract suite covers same-key retry, payload conflicts, invalid keys, response redaction, cancellation, actor isolation, and administrator access.
- Portal proxy tests prove that server-derived actor context is forwarded and browser-supplied identity cannot replace it.
- Real Chromium tests at desktop and mobile sizes exercise one intentional `502`, retry with the identical key, reuse of the durable job, delivery status rendering, explicit cancellation, and the terminal UI state.
- Mobile job history uses cards rather than a compressed table; the desktop layout keeps the compact table.

## Rollback

Rollback the application release. The added `owner_id` column is nullable and additive, so the prior binary continues to read existing job rows. Existing queue entries stay durable and are not deleted by rollback. Operators should not remove `owner_id` until every rollback window has closed.

This evidence records implemented behavior; it does not change the separate RM-3B decision to move Research state to an independent PostgreSQL project.
