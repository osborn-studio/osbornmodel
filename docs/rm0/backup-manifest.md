# RM-0 Backup Manifest (2026-07-25)

Backup directory (outside git): `/Volumes/AIMATE_WORK/osborn-runtime/rm0-backup-2026-07-25/`

## Method

- Database: `sqlite3 "file:<live-db>?mode=ro" ".backup '<dest>/research.db'"` — SQLite Online Backup API, consistent-while-live, taken against the running daemon without pausing it. Result is a standalone db (journal_mode `delete`, WAL content folded in — hence 3,575,808 bytes vs the live 3,555,328 main + 4,140,632 WAL).
- Reports + research corpus: **no separate files exist** — both live inside the same SQLite db (`reports`, `corpus_docs` + FTS5), so the single `.backup` covers them (see data-inventory.md).
- launchd plists copied: `com.refundai.backend.plist`, `com.refundai.tunnel.plist`.
- `.env` deliberately **NOT** copied — no secret values anywhere in the backup dir or docs/rm0 (env keys referenced by name only).

## Contents + SHA-256 (`checksums.txt` in the backup dir)

```
42b224eec10a9368febe1dd1fbea3e939b54053b98cea0cda919eef1ef5b8300  research.db
2c480a02987318f72efc2a284d3ad8f4ee3bd9203008579594b638f3d34a44b3  com.refundai.backend.plist
28d30eea9f1fb9e6ef3e8cca4aea39cfaad0e92dd9969f8164867aec7ff476bb  com.refundai.tunnel.plist
```

## Restore-verify (backup opened read-only, `mode=ro&immutable=1`)

| Table | Live count (07:45) | Backup count | Match |
|---|---|---|---|
| jobs | 40 | 40 | ✅ |
| sections | 218 | 218 | ✅ |
| reports | 36 | 36 | ✅ |
| corpus_docs | 200 | 200 | ✅ |
| corpus_fts | 200 | 200 | ✅ |

`PRAGMA integrity_check` on the backup: `ok`.

Gotcha recorded for future restores: a freshly `.backup`-ed copy refused a plain `mode=ro` URI open on this volume; `mode=ro&immutable=1` (or a normal read-write open of the copy) works.
