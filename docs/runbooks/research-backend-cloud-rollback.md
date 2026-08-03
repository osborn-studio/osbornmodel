# Runbook: OsbornModel Research API production rollback

The canonical Research origin is `https://research-api.osbornmodel.com`. Its
application container runs on Tencent Cloud Lighthouse and its authoritative
Research data is PostgreSQL in the separate `OsbornModel Research` Supabase
project. The Mac mini, launchd backend, and quick tunnel are retired and are
never rollback targets.

Secrets must stay in the restricted files on the host's encrypted volume. Do
not put a database URL, bearer, or provider key in arguments, logs, evidence,
chat, Docker environment metadata, or Git.

## First response

1. Freeze write-capable requests at nginx while keeping `/health`, `/ready`, and
   authenticated reads available where possible.
2. Record UTC time, deployed image ID, container status, public and loopback
   readiness status, queue counts, and PostgreSQL table counts. Do not record
   request or report bodies.
3. Decide whether the fault is application-only or data-layer. Do not mutate
   either database until this classification is made.

## Application-only rollback

Use this path only when PostgreSQL is healthy and the previous application
image is compatible with PostgreSQL.

1. Keep intake frozen and drain active leases within the configured shutdown
   grace period.
2. Preserve the current compose and restricted environment files under unique,
   timestamped names on `/var/lib/osbornmodel`.
3. Select a prior image that is explicitly PostgreSQL-compatible. Never choose
   a SQLite-only image merely because it is older.
4. Start the replacement on loopback shadow port `8991`. Require `/health` and
   `/ready` 200, unauthenticated `401`, correct historical counts, and an
   authenticated deterministic smoke.
5. Replace the production container on `8990`, verify through loopback, restore
   normal nginx intake, and repeat the public probes.
6. Trigger `rm2-availability.yml` and `rm2-synthetic-proof.yml`; retain the
   failed image and evidence until the incident is closed.

## PostgreSQL repair or restore

Use the separate migrator role over Supavisor session mode `5432`; runtime stays
on transaction mode `6543`. Both paths require CA verification.

1. Keep writes frozen and record the last known-good dump SHA-256 plus the six
   table counts and logical digests.
2. Restore into an independent database first. Apply the frozen migrations,
   restore the custom-format data-only dump, and run `npm run rm3:restore-verify`.
3. Do not overwrite the production schema unless the independent restore has
   passed and the owner has approved the exact destructive target.
4. After an approved restore, run the security gate, real-corpus parity, queue
   recovery checks, shadow smoke, and public workflows before reopening writes.

## SQLite boundary

The final verified SQLite backup is a cutover artifact, not a continuously
replicated standby. Before PostgreSQL accepts any production write, reverting
to that snapshot is possible only while intake remains frozen and the rollback
image/provider credentials are still valid.

After PostgreSQL accepts a production write, SQLite is stale. Never switch
traffic to it directly. Freeze intake, export and compare PostgreSQL, then
either repair PostgreSQL or execute an owner-approved reverse migration with
count, digest, integrity, and corpus parity gates. A copied database file is
not a valid backup; SQLite snapshots must be made with the online backup tool.

## Exit checks

- loopback and public `/ready` return 200 and `ready=true`;
- unauthenticated protected routes return 401;
- authenticated history and report reads match expected counts;
- queue has no orphaned or duplicate execution and recovery semantics pass;
- PostgreSQL TLS, least-privilege roles, RLS, and anon/authenticated denial pass;
- external availability and synthetic workflows pass;
- the execution ledger contains timestamps, IDs, counts, digests, and status
  only, with no secret or user payload.

The detailed SQLite-to-PostgreSQL procedure is in
[`rm3b-postgres-cutover.md`](rm3b-postgres-cutover.md).
