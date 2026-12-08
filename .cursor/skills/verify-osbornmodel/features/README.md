# Feature map

Run one with `session.sh <feature>` (launch -> doctor -> drive -> cleanup) or `drive.py <feature>` against a launched stack.

| feature | proves | source of truth |
|---|---|---|
| [`backend-api`](backend-api.md) | `/health` public; 401 on all protected routes without or with a wrong bearer; job submitted -> `done` -> HTML report; idempotent resubmit; search; cancel; finished job survives `kill -9` + restart | `research-backend/src/routes.ts`, `queue/`, `README.md` |
| [`backend-guard`](backend-guard.md) | production refuses mock/omitted providers (exit 78) and a missing `BACKEND_API_KEY` | `src/provider-guard.ts`, `src/config.ts` |
| [`portal-gate`](portal-gate.md) | public pages 200, anonymous redirect to `/login`, login form, failed-login message, anonymous API 401, e2e login handle exists | `portal-v2/proxy.ts`, `lib/access/gate.ts`, `app/login/page.tsx` |
| [`backend-gates`](backend-gates.md) | tsc + vitest of the backend | `.github/workflows/research-backend-ci.yml` |
| [`portal-gates`](portal-gates.md) | eslint, build, vitest, Chromium component check, secret scan, digest test | `.github/workflows/ci.yml` |
| `blocked` | each line names the credential / service it needs | `drive.py` `BLOCKED` list |

## Not covered (and why)

- Everything behind login: model black boxes (`/models/*`), run history and replay, research queue UI, DCF, valuation workbench, admin approval. They need a real Supabase project; the repo ships no stand-in. Their logic is covered by the mocked vitest suite (`portal-gates`).
- `npm run test:e2e` (needs `E2E_EMAIL` / `E2E_PASSWORD`; its login helper is also stale, see `portal-gate`).
- Portal -> backend proxy (production build only talks to the fixed cloud origin), real LLM/search providers, PostgreSQL storage and `rm3:*` scripts, docker image/container contracts, `npm audit`, rm2 availability/synthetic-proof workflows, Tencent deployment.
- The v1 `portal/` package.

## Notes for readers of a run

- Seeds are synthetic (`合成科技有限公司`); keys are invented (`synthetic-*-not-a-secret`) and only valid on loopback.
- Ports: backend 18990, portal 3101 (not 3100 / 8990).
