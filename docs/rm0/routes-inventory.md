# RM-0 Routes Inventory (2026-07-25)

Baseline commit: `f4398d02` (main, incl. PR #26 route lockdown).
Evidence: `portal-v2/app/api/**/route.ts`, `portal-v2/lib/backend-proxy.ts`, `research-backend/src/routes.ts`.

## Proxy mechanism

`portal-v2/lib/backend-proxy.ts` — `proxyBackend(path, init)`:
- Server-side only (edge runtime routes). Browser never talks to backend directly.
- Reads env `RESEARCH_BACKEND_URL` + `BACKEND_API_KEY` (names only; values in Vercel env).
- Injects `Authorization: Bearer <BACKEND_API_KEY>`, `Content-Type: application/json`.
- Missing config → `503 {error:"研究后端未配置"}`; fetch throw → `502 {error:"研究后端不可达"}`.
- Streams backend response body through with backend status code; Content-Type passed through (default `application/json`).

`RESEARCH_BACKEND_URL` is a cloudflared quick-tunnel URL, auto-rotated into Vercel by `ops/tunnel-sync.sh` (launchd `com.refundai.tunnel`).

## Portal routes → backend routes (all `runtime = "edge"`, `dynamic = "force-dynamic"`)

| Portal route | Method | Portal auth layer | Backend call | Notes |
|---|---|---|---|---|
| `/api/research/jobs` | GET | `requireUser()` | `GET /jobs[?taskType=…]` | taskType passthrough, URL-encoded |
| `/api/research/jobs` | POST | `requireUser()` | `POST /jobs` | body passthrough (text) |
| `/api/research/jobs/[jobId]` | GET | `requireUser()` | `GET /jobs/:id` | jobId URL-encoded |
| `/api/research/jobs/[jobId]/report` | GET | `requireUser()` | `GET /jobs/:id/report` | HTML passthrough |
| `/api/diligence/jobs` | GET | `requireUser()` | `GET /jobs` | legacy alias; no taskType filter |
| `/api/diligence/jobs` | POST | `requireUser()` | `POST /jobs` | body passthrough |
| `/api/diligence/jobs/[jobId]` | GET | `requireUser()` | `GET /jobs/:id` | |
| `/api/diligence/jobs/[jobId]/report` | GET | `requireUser()` | `GET /jobs/:id/report` | |
| `/api/pitch` | POST | `assertEntitled("model","pitch")` | `POST /pitch` | |
| `/api/dcf` | POST | `assertEntitled("model","dcf")` | `POST /dcf` | on `res.ok` fire-and-forget `saveMemory(model_run)` |
| `/api/dcf/recompute` | POST | `assertEntitled("model","dcf")` | `POST /dcf/recompute` | deterministic, no LLM |
| `/api/search` | POST | `requireUser()` + `consumeSearch(user)` quota (429 when exhausted) | `POST /search` | on `res.ok` fire-and-forget `saveMemory(search)` |

No portal route currently calls backend `POST /fresh-data` (grep of `portal-v2/app` + `portal-v2/lib` finds no caller). It is reachable only backend-side (DCF pipeline injects fresh data internally) — but the HTTP endpoint exists and is Bearer-guarded.

All auth failures in portal routes funnel through `accessErrorResponse(e)` (from `@/lib/auth-server`).

## Backend routes (`research-backend/src/routes.ts`, Hono app on :8990)

Guard: `bearerAuth({ token: BACKEND_API_KEY })` applied to `/jobs`, `/jobs/*`, `/pitch`, `/dcf`, `/dcf/*`, `/search`, `/fresh-data` (fail-closed since PR #26; test asserts every registered route except `/health` returns 401 without bearer).

| Route | Method | Guard | Behavior |
|---|---|---|---|
| `/health` | GET | none | `{ok:true}` |
| `/jobs` | POST | Bearer | create job (new `{taskType,input}` or legacy `{companyName,notes}`→diligence); validate via task registry; 201 `{jobId}`; enqueue |
| `/jobs` | GET | Bearer | `{jobs:[summary]}`, optional `?taskType=`, limit 50 |
| `/jobs/:id` | GET | Bearer | summary + `notes,error,updatedAt`; 404 if missing |
| `/jobs/:id/report` | GET | Bearer | 404 missing job / 409 not `done` / 404 report missing / 200 `text/html` |
| `/pitch` | POST | Bearer | 503 if no primary LLM; 400 no material; 502 on generation error; else Deck JSON |
| `/dcf` | POST | Bearer | 503 if no primary; 400 no company; 502 on error; else DcfResponse+html |
| `/dcf/recompute` | POST | Bearer | 400 no assumptions; 502 on error; deterministic recompute (no LLM) |
| `/search` | POST | Bearer | `{results:[…]}`; empty results if search unconfigured or provider throws (non-fatal) |
| `/fresh-data` | POST | Bearer | `{entity,asOf,facts:[…]}`; empty facts if search unconfigured |

Task registry ids (`src/tasks/`): `diligence`, `investor-tracking`, `ma-scan`, `pe-portfolio`, `ic-memo`, `industry-chain`.

Observation: `deriveTitle()` in routes.ts only special-cases diligence / investor-tracking / ma-scan / pe-portfolio; `ic-memo` and `industry-chain` jobs get the raw taskType string as title.
