---
name: verify-osbornmodel
description: Verify OsbornModel (real-estate underwriting "model black box" portal - Next.js 16 portal-v2 with Supabase login, and the Hono/SQLite research-backend with a durable job queue) the way a user and CI do - start the real research-backend with mock providers and throwaway SQLite, drive its HTTP API (bearer gate, jobs, report, idempotency, cancel, kill -9 durability), start the production-built portal and drive /login and the anonymous gate in Playwright chromium, check the production fail-closed guards, then run the repo's own gates (eslint, tsc, vitest, chromium component check, secret scan) - all in a no-network namespace. Use to prove a change under portal-v2/ or research-backend/ works, or when asked to "verify osbornmodel".
---

# verify-osbornmodel

Product: two Node **22.23.1** (exact pin) packages.

- `portal-v2/` - Next.js 16 portal (Chinese UI), Supabase cookie auth + RLS, five registered financial models computed server side, run history/replay, research tasks. `proxy.ts` is the gate (public: `/login /register /recover /reset /pending /auth/* /api/auth/*`; everything else redirects to `/login?from=`; `/api/*` answers 401 `UNAUTHENTICATED`).
- `research-backend/` - Hono server (`src/index.ts`), durable job queue in SQLite (PostgreSQL in production), pipelines for diligence/research/search/DCF/pitch. Every route except `GET /health` needs `Authorization: Bearer <BACKEND_API_KEY>`. Non-production defaults to **mock** LLM/search providers; production refuses them (exit 78).
- `portal/` (v1) is legacy and not driven.

## Ground rules

- Changes no product code and never weakens a check. It writes git-ignored `node_modules/` and `.next/`.
- Never connects out while driving. `session.sh` runs everything after `setup.sh` inside `unshare -rn` (loopback only) as a
  non-root user. Anything needing a real Supabase project, a provider key, docker, the registry or a production URL is BLOCKED, never PASS.
- Children run under `env -i` with synthetic values only (`SYNTH_*` in `scripts/env.sh`: a closed-port Supabase URL, an invented
  anon key and backend key). `doctor.sh` fails if a real-looking Supabase/provider/E2E variable is present.
- The portal is built **in `setup.sh`, with network**, because `next/font/google` fetches fonts at build time. The production build also refuses any
  `RESEARCH_BACKEND_URL` except `https://research-api.osbornmodel.com`, so it is built with that variable unset. The result is read back from `$VERIFY_ROOT/logs/portal-build.rc`.
- Backend runs prove the queue/worker/pipeline/HTTP contract with the **mock** providers, not model quality.
- A failing check stays FAIL and is reported, not fixed here.

## Quick start

```bash
.cursor/skills/verify-osbornmodel/scripts/session.sh                       # everything (~5 min)
.cursor/skills/verify-osbornmodel/scripts/session.sh backend-api portal-gate   # the user-facing part (~1 min)
```

`session.sh` = `setup.sh` (network, once; cache in `~/.cache/verify-osbornmodel`: Node 22.23.1 from npm, `npm ci` in both packages, python venv with
Playwright + chromium, node Playwright chromium, portal `npm run build`) then, in the namespace: `launch.sh` -> `doctor.sh` -> `drive.py <features>` -> `cleanup.sh` (always, via trap).
Exit 0 only if nothing FAILED and nothing is BLOCKED; with the blocked list present the exit is 1 by design.

Pieces usable on their own: `setup.sh`, `launch.sh` (idempotent), `backend.sh start|stop|kill9`, `doctor.sh` (read-only),
`drive.py` (needs a launched stack; use `~/.cache/verify-osbornmodel/tools/bin/python`), `cleanup.sh`.

## Launch

`launch.sh` starts the research-backend (`node_modules/.bin/tsx src/index.ts`, `PORT=18990`, `SEARCH_PROVIDER=mock`, `DATABASE_PATH` under `$RUN_DIR`,
`JOB_LEASE_MS=5000`) and `next start -H 127.0.0.1 -p 3101` for the built portal. Ready = backend `/ready` 200 and portal `/login` 200. Ports 18990/3101 are refused if taken
(the repo's own e2e uses 3100, production backend 8990).

## Drive

Details and expected values in `features/README.md`.

| feature | what it does |
|---|---|
| `backend-api` | public `/health`+`/ready`; 401 on every protected route without/with wrong bearer; 400s; `POST /jobs` -> done -> HTML report (mock) -> list; idempotency; search; cancel; **kill -9 + restart keeps the finished job** |
| `backend-guard` | `NODE_ENV=production` with default or explicit `mock` providers -> exit 78 naming the variable; no `BACKEND_API_KEY` -> no start |
| `portal-gate` | public pages 200; `/login` form in chromium; anonymous pages redirect to `/login`; failed login shows the page's own error; anonymous `/api/*` -> 401 JSON; the repo's e2e login handle exists on the real page |
| `backend-gates` | `tsc --noEmit`, `vitest` (CI job `research-backend-ci.yml` minus docker) |
| `portal-gates` | `eslint`, build (from setup), `vitest`, earnings-quality component in chromium, secret scan, digest test (CI job `ci.yml`) |
| `blocked` | signed-in portal, e2e, proxy to the cloud backend, real providers, Postgres, docker, audit, production workflows |

## Evidence

`$VERIFY_ROOT/evidence/<stamp>-<feature>/summary.json` (+ `login.png`, `login-failed.png`, `report.html`, one log per command).
`$VERIFY_ROOT` defaults to `/tmp/verify-osbornmodel`; service logs in `$VERIFY_ROOT/logs`. A claim of "verified" must cite a `summary.json` with 0 FAIL; BLOCKED counts are reported next to the passes.
Proof standards: the backend is driven over real HTTP against a real SQLite file and restarted after `kill -9`; the portal in a real browser; side effects (job state, report body) are read back through the API.

## Cleanup

`cleanup.sh` stops the portal and backend it started and deletes `$VERIFY_ROOT/run` (SQLite data, home). Evidence, logs and the tool cache stay.

## Known behaviour that is not a bug (recorded, not failed)

- With the synthetic Supabase URL a login attempt shows 认证服务暂不可用，请稍后再试 and stays on `/login`.
- Backend reports from the mock pipeline are titled （Mock）示例公司全称; that is the fixture, not a defect.
- `npm ci` prints "install-scripts" warnings; the packages used here (better-sqlite3 prebuilt, esbuild) work without running them.

## Maintain

When a feature changes: update the expected values in `drive.py` from `features/README.md`, rerun the affected feature, and keep the map honest: what cannot be
proven here stays BLOCKED with the reason. New routes on the backend must be added to the 401 list in `drive.py` (the repo also enforces this in `tests/api.test.ts`).
Not covered: see the end of `features/README.md`.
