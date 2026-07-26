# RM-2 Execution Ledger

This append-only ledger records non-secret evidence for OsbornModel RM-2.
It is independent from the closed 2026-07-25 Release Closeout ledger.

| Time | Event | Repository ref | Evidence | Result |
|---|---|---|---|---|
| 2026-07-26T01:55:00Z | rm2-preflight: baseline recorded | origin/main `a99b36e754e7f792371744c7a843975d9d34b44d` | `gh pr list --state open` returned zero open PRs; worktree `codex/rm2-baseline` created at exact baseline SHA | PASS |
| 2026-07-26T01:58:00Z | rm2-baseline: full baseline verification on clean origin/main | `a99b36e` | research-backend: 40 files / 256 tests + `tsc --noEmit` clean (Node 22.22.1); portal-v2: 48 files / 390 tests + next build clean; local `docker build` tag `rm2-preflight` image `4af10bfa5439` | PASS |
| 2026-07-26T02:01:00Z | rm2-baseline: inventory TDD red phase | `codex/rm2-baseline` | `rm2-inventory.test.ts` failed with "Failed to load url ../scripts/rm2/inventory" (script absent by design) | RED as expected |
| 2026-07-26T02:03:00Z | rm2-baseline: inventory implemented, tests green | `codex/rm2-baseline` | `scripts/rm2/inventory.ts` read-only open, metadata+counts only, canonical JSON, basename+digest path redaction, non-zero on integrity failure; 5/5 tests pass | PASS |
| 2026-07-26T02:04:00Z | rm2-baseline: backup/restore TDD red phase | `codex/rm2-baseline` | `rm2-backup.test.ts` failed with "Failed to load url ../scripts/rm2/backup" (scripts absent by design) | RED as expected |
| 2026-07-26T02:06:00Z | rm2-baseline: backup + restore-verify implemented, tests green | `codex/rm2-baseline` | `scripts/rm2/backup.ts` uses better-sqlite3 online backup API (WAL-content capture proven with open writer); `scripts/rm2/restore-verify.ts` independent open with documented readonly-then-plain fallback; 9/9 rm2 tests pass | PASS |
| 2026-07-26T02:06:30Z | rm2-baseline: full suite and build after additions | `codex/rm2-baseline` | research-backend 42 files / 265 tests pass; `tsc --noEmit` clean (scripts/rm2 now type-checked) | PASS |
| 2026-07-26T02:07:00Z | rm2-baseline: synthetic baseline evidence generated | `codex/rm2-baseline` | `docs/evidence/rm2/baseline.json` from synthetic fixture db only (no production data touched); CLI round-trip: backup 13 pages, integrity ok, restore-verify ok=true (schema/rowCounts/logicalDigest all match) | PASS |
| 2026-07-26T02:12:00Z | rm2-baseline: independent codex data-safety review (read-only exec) | `0bc463b` | Verdict: no P1; two P2 notes: (1) restore-verify plain-open fallback is writable — this is the documented RM-0 pragmatic fallback, recorded in the report `openMode` field, only WAL-recovery housekeeping possible; (2) evidence not byte-identical across fixture regeneration — plan requires deterministic JSON key order (tested), not cross-regeneration reproducibility (fixture uses UUIDs/timestamps by design) | PASS (P2s dispositioned, no code change) |
