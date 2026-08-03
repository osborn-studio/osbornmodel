# rm3-pg-evidence

Local-only evidence harness for **ADR-RM-006** (OsbornModel PostgreSQL selection).

This package is **not part of the product**. It is never built, never deployed, and is not referenced
by `research-backend` or `portal-v2`. It exists so the measurements in
`docs/evidence/rm3/` can be reproduced and audited.

The original parity and queue scripts refuse to run against anything that is not
`127.0.0.1` / `localhost`. The production-gate script is separately allowlisted to the
dedicated OsbornModel Research project, its migrator role, and Supavisor port 6543; it
creates and removes only `rm3_gate_*` schemas and never emits a connection string.

## Scripts

| Command | Writes | What it measures |
|---|---|---|
| `npm run parity` | `docs/evidence/rm3/pg-fts-parity.json` | The frozen 17-query FTS5 baseline replayed against five PostgreSQL full-text strategies, plus a CJK substring diagnostic and index-usability probes. |
| `npm run queue` | `docs/evidence/rm3/queue-compat.json` | pg-boss, Graphile Worker and a hand-rolled `FOR UPDATE SKIP LOCKED` queue across direct, session-pooled and transaction-pooled endpoints, plus the underlying primitives. |
| `npm run supavisor:live` | `docs/evidence/rm3/2026-08-03-supavisor-library-gate.json` | The same three pinned queue choices against the approved project's real Supavisor transaction pooler, including a Graphile `LISTEN/NOTIFY` diagnostic. Requires `RM3_SUPAVISOR_MIGRATOR_URL` and `RM3_SUPAVISOR_CA_PATH`. |

Env overrides: `PGURL`, `PARITY_OUT`, `PG_IMAGE_DIGEST`.

## Pinned versions

Libraries are pinned exactly (no `^`) in `package.json`: `pg@8.16.3`, `pg-boss@10.3.2`,
`graphile-worker@0.16.6`, `tsx@4.20.3`. Container setup and image digests are in
`docs/evidence/rm3/README.md`.

## The two methodology traps these scripts avoid

1. **A pooler with an idle client is not a pooler.** With `default_pool_size=20` and one client,
   PgBouncer hands the same physical backend back every time, so `PREPARE` … `EXECUTE` and temp tables
   appear to survive transaction mode. Only the six-concurrent-client probe forces real multiplexing,
   and only that probe exposes the failure. Every session-state conclusion comes from the concurrent
   probe.
2. **`pg_trgm %` is the wrong operator for document search.** It compares whole-string similarity, so a
   short term against a long document always falls below the threshold. `<%` (`word_similarity`) is
   reported alongside so the comparison is not a straw man — and the CJK diagnostic then shows that
   `<%` is *also* not FTS5-equivalent, which `ILIKE` + `gin_trgm_ops` and `pgroonga` are.
