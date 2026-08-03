# RM-3B SQLite → PostgreSQL production cutover

This runbook moves only the OsbornModel Research workload to the dedicated
Supabase project `xwawomhbenqjexuqiniv` (`OsbornModel Research`, Singapore).
Portal authentication remains in the existing Portal project. The Mac mini is
not a rollback target.

## Fixed architecture

- Runtime: role `osbornmodel_runtime` through Supavisor transaction mode on
  port `6543`, pool size 6, unnamed parameterized queries only.
- Migration and backup: role `osbornmodel_migrator` through Supavisor session
  mode on port `5432`, connection limit 2.
- TLS: CA verification is mandatory; the CA is mounted read-only at
  `/run/secrets/prod-ca-2021.crt`.
- Schema: `research`; `anon`, `authenticated`, and `PUBLIC` have no access.
- Queue: application-owned `FOR UPDATE SKIP LOCKED` leases. pg-boss is a
  measured fallback; Graphile Worker is rejected because its notification fast
  path did not operate correctly through the production pooler.

## Preconditions

Do not freeze production until all of these are green:

1. the 2-hour Supavisor endurance result is `PASS`;
2. runtime and migrator are separate non-privileged roles;
3. Data API is disabled and the six research tables have RLS enabled;
4. `anon` and `authenticated` have no schema or table privileges;
5. the production candidate image passes unit, integration, build, dependency,
   and container gates;
6. the current SQLite database reports no unfinished job and no active lease;
7. the current image ID, environment-file backup, SQLite online backup, and
   nginx configuration are recorded without printing secrets.

## Freeze and migrate

1. Put the Research API behind the maintenance response so no write-capable
   request can enter. Keep safe reads available and do not repoint Portal to
   another backend.
2. Wait for `/jobs` and `job_queue` to have no active work. While intake remains
   frozen, produce a final SQLite snapshot from the still-running old container
   with the online backup tool. A raw copy of the database file is forbidden.
3. Run `PRAGMA integrity_check`, record the snapshot's SHA-256 and table
   inventory, and copy it to the operator workstation with mode `0600`. Keep the
   old container serving reads until the PostgreSQL shadow is proven.
4. Confirm every target PostgreSQL table is empty. Run `npm run rm3:migrate`
   against the session-pooler migrator URL. The tool performs all six table
   inserts and count/digest verification inside one serializable transaction.
5. Run real-corpus parity against the transaction-pooler runtime URL. It must
   match the final SQLite backup and prove use of
   `corpus_docs_search_trgm_idx`.
6. Run `npm run rm3:dump` to create the fixed-name custom-format, data-only dump
   over the session endpoint. Restore it into the independent local database
   `rm3_restore_drill_20260803`, and run `npm run rm3:restore-verify`.
7. Do not proceed unless migration, parity, and independent restore evidence
   all report `PASS`.

Database URLs and provider keys are loaded from mode-`0600`/`0640` files. They
must never be supplied as command arguments, committed, echoed, or included in
evidence. The migrator password is retained separately at
`/var/lib/osbornmodel/secrets/postgres-migrator-password` (`0600 root:root`) and
must never be mounted into the runtime container.

## Deploy and prove

1. Mount the CA and the encrypted-volume secret file into the candidate
   container. Start it on the loopback-only shadow port `8991`.
2. Verify `/health`, `/ready`, unauthenticated `401`, history visibility, and a
   deterministic authenticated smoke against PostgreSQL.
3. Switch nginx from the old container on `8990` to the verified candidate,
   reload nginx, and repeat the public probes at
   `https://research-api.osbornmodel.com`.
4. Trigger `rm2-availability.yml` and `rm2-synthetic-proof.yml`. Keep the old
   image and final SQLite backup intact until both independent checks pass.
5. Record the deployed image ID, public response metadata, database counts and
   logical digests. Evidence contains key fingerprints only, never key values.

## Rollback

Before any PostgreSQL write from production, rollback is: restore the old
secret-file backup and compose file, start the preserved SQLite image, return
nginx to port `8990`, and verify public readiness.

After PostgreSQL accepts a production write, SQLite is stale. Do not blindly
switch back. Freeze intake, export/compare PostgreSQL, and either repair the
PostgreSQL deployment or perform an explicitly approved reverse migration.
The Mac mini and Cloudflare quick tunnel remain forbidden rollback paths.
