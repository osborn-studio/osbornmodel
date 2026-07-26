# Runbook: research-backend cloud restore (Tencent Cloud CVM, ap-singapore)

- Status: **SKELETON — no restore has happened in production.** Procedure for
  restoring the SQLite database onto the Tencent Cloud CVM's CBS volume and for the
  independent restore-verify drill. It provisions nothing on its own.
- Authority: RM-2 plan `2026-07-26-osbornmodel-rm2-cloud-backend-deployment.md`
  (sha `027f2125`) §10 (data migration + restore drill); **ADR-RM-001** (Tencent CVM),
  **ADR-RM-002** (encryption/retention/deletion), **ADR-RM-003** (backup + restore
  mechanism, write-freeze cutover).
- Uses the existing, tested scripts (no new runtime code): `rm2:backup`
  (`scripts/rm2/backup.ts`, SQLite online backup API), `rm2:restore-verify`
  (`scripts/rm2/restore-verify.ts`, independent open + integrity/schema/row-count/
  logical-digest), `rm2:inventory` (`scripts/rm2/inventory.ts`, metadata-only), and the
  pinned corpus-parity suite (`tests/corpus-parity.test.ts`,
  `docs/evidence/rm2/corpus-parity.json`, sha256 `dad571e4…06cf93`).
- Marking convention: **[OWNER]** = owner-only (Tencent console/CloudShell, COS/CBS,
  Mac). **No secret value or production row content ever transits chat, git, osstack
  events, command arguments, or logs.** Backups and inventories are referenced by
  SHA-256 + counts, never by content.

## Backup sources (ADR-RM-003)

1. **SQLite online backup** (`rm2:backup`) → **COS** encrypted bucket. The primary,
   application-level, WAL-consistent export. Pulled over authenticated HTTPS to
   owner-controlled encrypted storage on the ADR-RM-002 retention schedule.
2. **CBS snapshot** (platform layer) of the mounted data disk — a block-level
   point-in-time copy.
3. Owner-side copies on encrypted Mac/SSD storage (as today).

Every restore is verified with `rm2:restore-verify` **before it is trusted**.

## A. Restore into the Tencent CVM CBS volume (cutover path — ADR-RM-003 §4) [OWNER]

Performed under the §10 write-freeze (Mac drained to zero jobs, WAL checkpointed,
final online backup taken, backup SHA-256 + sanitized inventory recorded).

1. **[OWNER]** Copy the final online backup file to the CVM (or pull it from COS on the
   CVM) into a **new path** under the CBS data root, e.g.
   `/var/lib/osbornmodel/restore-<timestamp>/research.db`. **Do not overwrite the only
   good copy** — restore beside it, then select atomically.
2. Agent-side (on the CVM, no secrets): verify the restored copy independently:

   ```sh
   cd research-backend
   RESTORE_DB=/var/lib/osbornmodel/restore-<timestamp>/research.db \
     npx tsx scripts/rm2/restore-verify.ts
   ```

   Confirm `ok=true` (integrity `ok`, schema inventory match, row counts match,
   logical digest match). If not `ok`, STOP — do not select it.
3. **[OWNER]** Atomically select the verified copy as the live database
   (`DATABASE_PATH=/var/lib/osbornmodel/research.db`) — move/symlink swap, then start
   the container. Never point the live path at an unverified file.
4. Agent-side: rebuild/verify FTS objects and run the pinned CJK/trigram parity suite
   against the cloud copy:

   ```sh
   npm --prefix research-backend test -- corpus-parity.test.ts
   ```

   Compare IDs, ordering, counts, and normalized digest with the RM-0 baseline
   (`corpus-parity.json` sha256 `dad571e4…06cf93`). Any drift = STOP.
5. Ledger (non-secret): backup SHA-256, inventory counts, `restore-verify` result,
   corpus-parity digest match.

## B. Independent restore drill (§10 Step 4) [OWNER + agent]

Prove the backup restores somewhere **other** than the live volume — a second clean
location or a disposable container — so restore is not entangled with production.

1. **[OWNER]** Provision a disposable location: a second directory on the CVM, a
   scratch CBS volume, or a local Docker container with a temp mount. No production
   traffic touches it.
2. Agent-side: restore the same backup there and run the full verification set:

   ```sh
   cd research-backend
   RESTORE_DB=/tmp/restore-drill/research.db npx tsx scripts/rm2/restore-verify.ts
   RESTORE_DB=/tmp/restore-drill/research.db npx tsx scripts/rm2/inventory.ts   # metadata only
   npm --prefix research-backend test -- corpus-parity.test.ts
   ```

   Confirm integrity, schema, row counts, report digests, and corpus parity all match.
3. Ledger: drill location (non-secret), verify result, parity digest. **Zero
   production payloads committed** — inventory is metadata-only by construction.

## C. Restore from COS (disaster path) [OWNER]

If the CBS volume is lost:

1. **[OWNER]** Download the latest `rm2:backup` object from the **COS** encrypted
   bucket to the (new or repaired) CBS data root — a **new path**, per A.1.
2. Agent-side: `rm2:restore-verify` as in A.2; only select if `ok=true`.
3. Alternatively, **[OWNER]** restore the CBS from a **CBS snapshot** (platform-level,
   block copy), then run `rm2:restore-verify` on the resulting DB before trusting it.
   Prefer the application-level COS backup when both exist — it is WAL-consistent and
   independently verified; use the CBS snapshot as the fallback.
4. Ledger: source (COS object or CBS snapshot id, non-secret), verify result.

## D. Bridge-expiry interaction (ADR-RM-003)

- A restored database carries whatever `bridge-expiry.json` state is baked into the
  image, not the DB; restoring the DB does **not** reset the bridge deadline. `/ready`
  continues to expose `bridgeExpired` from the image, and the CI bridge-expiry gate
  (`scripts/rm2/check-bridge-expiry.ts`) still governs merges. Do not treat a restore
  as a way to extend the bridge — that requires the owner-gated renewal block.

## E. Verification checklist (any restore)

- [ ] Restore written to a **new** path; the prior good copy never overwritten.
- [ ] `rm2:restore-verify` reports `ok=true` (integrity/schema/row-counts/digest).
- [ ] Corpus-parity suite matches the pinned `corpus-parity.json` digest.
- [ ] Live `DATABASE_PATH` points only at a **verified** copy.
- [ ] Ledger row appended with SHA-256 + counts + digests only — **no row content, no
      report bodies, no secrets.**
