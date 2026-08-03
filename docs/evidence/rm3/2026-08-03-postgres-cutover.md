# RM-3B PostgreSQL production cutover — 2026-08-03

## Outcome

**PASS.** OsbornModel Research production now uses the dedicated Supabase PostgreSQL project
`xwawomhbenqjexuqiniv` in Singapore through Supavisor transaction mode. SQLite is a sealed rollback
artifact only and is no longer on the write path. Production image `f1c2f14` is healthy, the public
readiness endpoint is green, and independent GitHub availability and deep synthetic proofs pass.

## Accepted target and security boundary

- Project: `OsbornModel Research`, same `Gilbert Business Pro` billing organisation, Micro compute
  (**US$10/month** marginal), region `ap-southeast-1`.
- Data API and automatic schema exposure are disabled. All six research tables have RLS enabled;
  `anon` and `authenticated` have no table access.
- Runtime and migrator are separate least-privilege roles with connection limits of 20 and 2.
- Runtime uses Supavisor transaction mode on 6543; migrations use session mode on 5432.
- Client TLS verifies the downloaded project CA with `rejectUnauthorized=true`. Supabase SSL
  enforcement is enabled and an explicit plaintext connection attempt was rejected.
- All eight secret-bearing production values were checked against Docker metadata after shadow and
  production starts; matches: **0**.

Machine-readable security evidence:
`2026-08-03-supabase-security-gate.json` (**PASS**).

## Pre-cutover acceptance gates

| Gate | Result |
|---|---|
| Real Supavisor library gate | pg-boss passed; Graphile Worker was rejected because its notification path did not deliver in the acceptance window; the selected hand-rolled `FOR UPDATE SKIP LOCKED` queue partitioned 24 jobs across three workers with no duplicates. |
| Live PostgreSQL adapter contract | 7/7 passed in one isolated single-process run. |
| Two-hour Supavisor endurance | 7,206,723 ms; 525 cycles; 3,150 submitted; 3,075 completed; 75 cancelled; 105 retried; 52 forced reconnects; **0 duplicates; 0 errors**; p95 11,161 ms. Independent cleanup verified all six tables empty. |
| Security | CA-verified TLS, enforced SSL, separate roles, RLS, runtime-only policies and anon/authenticated denial all passed. |
| Real corpus | 595 rows; 24 trigram and 12 short-CJK probes passed; trigram index used; server execution 0.078 ms; client p95 333 ms. |
| Independent restore | Custom-format dump restored into a separate local PostgreSQL 17 database; six-table counts and logical digests plus the `corpus_docs` identity sequence matched. |

Evidence: `2026-08-03-supavisor-library-gate.json`,
`2026-08-03-supavisor-2h-sustain.json`, `2026-08-03-real-corpus-parity.json` and
`2026-08-03-postgres-restore-drill.json`.

## Final migration and production switch

1. At approximately `2026-08-03T12:30Z`, nginx returned 503 for non-GET API requests while readiness
   remained 200. Queue state was 0 queued / 0 leased.
2. The final online SQLite backup was written as
   `osbornmodel-rm3b-final-20260803T123009Z.sqlite`: 5,107,712 bytes, integrity `ok`, SHA-256
   `05b359986b87f70140bcdb55c41ebeb4e1d018becc20cd8862f71934fad63976`.
3. One serializable migration through the migrator session endpoint copied all six tables. Counts and
   logical digests matched: 55 jobs, 282 sections, 49 reports, 0 fresh-data runs, 595 corpus documents
   and 6 queue entries. One corpus cell contained two NUL characters; migration replaced them with the
   reserved visible symbol U+2400 after a collision check, and recorded the reversible transform.
4. A shadow instance on loopback port 8991 passed readiness, auth, history, report, corpus, queue and
   metadata-leak checks. Production then switched at `2026-08-03T12:37:28Z` to PostgreSQL image
   `608dda8` (`sha256:f35a52e7…`). The write freeze was removed after public checks passed.
5. Independent deep proof found one PostgreSQL-only compatibility defect: a non-UUID missing job ID
   reached a `uuid` query and returned 500. A test first reproduced the failure, then all detail,
   cancellation and report routes were changed to return 404 before storage access. Backend verification
   passed 61 files / 526 tests with 10 intentional skips and a clean TypeScript build.
6. The fixed source commit `f1c2f14` was built natively on the production AMD64 host from a tracked-only
   Git archive as image `sha256:d08e5a89da6a3fecdd3c360afeffc8d19668ac7d49c3b6fd359739edf75d1bba`.
   Its shadow smoke passed 10 checks, 0 failures and 2 intentional skips. With the queue at 0 active,
   production was replaced at `2026-08-03T12:48:38Z`; startup reported PostgreSQL, corpus 595, queue
   done 6, recovery/adoption/defer all 0. The two co-resident services retained byte-identical start
   times and restart count 0.

Machine-readable migration evidence:
`2026-08-03-sqlite-postgres-migration.json` (**PASS**).

## Independent external proof

- Public `https://research-api.osbornmodel.com/ready`: HTTP 200,
  `{"ready":true,"bridgeExpired":false}`.
- Public `https://osbornmodel.com/`: HTTP 307 to the login route, as expected.
- GitHub availability proof: [run 30815160130](https://github.com/gilosbornhello/re-fund-ai/actions/runs/30815160130) — **PASS**, no active service incident.
- GitHub deep synthetic proof: [run 30815162410](https://github.com/gilosbornhello/re-fund-ai/actions/runs/30815162410) — **PASS**, including history 404, leak gate and sanitized artifact upload.
- PR checks at `f1c2f14`: general CI, backend test/typecheck/secret scan and Docker build gate — all **PASS**.
- osstack closeout loop `loop_93ebbbf8-3161-405e-b5c0-b9173373eef6`: four discovered diff tasks,
  four independent executions of the configured Portal + Research API verification command, success rate
  1.0, issue count 0; report, scorecard and checksumed proof pack generated locally.

## Rollback boundary

The pre-cutover SQLite backup and old compose/env definitions remain timestamped on the encrypted
production volume. They are forensic and migration-source artifacts, not a blind rollback target:
once PostgreSQL accepted any new write, SQLite became stale. A rollback now requires the documented
PostgreSQL-first recovery procedure or an explicitly verified reverse migration; replacing PostgreSQL
with the sealed SQLite file would discard post-cutover data.

## Method corrections retained in the record

- The first source transfer for image `608dda8` was incomplete and failed its build because
  `tsconfig.json` was absent. It was never deployed. The corrected build used a complete compressed Git
  archive and verified required files before building.
- One early adapter run overlapped cleanup from a prior uncaptured process and failed a foreign-key
  assertion. The accepted result is the subsequent isolated single-process 7/7 run; teardown is now
  explicit.
- The first shadow detail probe used `done.jobId` although the API returned `done.id`, producing a
  request for `undefined`. The corrected probe returned detail/report 200; this was a probe bug.
- The first independent post-cutover synthetic proof was intentionally left red and recorded because it
  exposed the invalid-UUID 500. The regression was fixed and both independent workflows were rerun to
  green before merge.
