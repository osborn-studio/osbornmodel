# backend-api

The research-backend HTTP API on a real SQLite file with mock providers.

## Sub-features

- public `GET /health`, `GET /ready`
- bearer gate on every other route
- `POST /jobs` (diligence), idempotencyKey, `GET /jobs`, `GET /jobs/:id`, `GET /jobs/:id/report`, `POST /jobs/:id/cancel`
- `POST /search`, `/dcf`, `/pitch`, `/fresh-data` input validation
- durable queue across `kill -9`

## How to get to it (user POV)

Only caller in production is the portal's `proxyBackend` with `BACKEND_API_KEY`; the skill calls the same HTTP routes directly with the synthetic key.

## Driving it with drive.py

```bash
.cursor/skills/verify-osbornmodel/scripts/session.sh backend-api
```

`drive.py backend-api` uses urllib against `http://127.0.0.1:18990`; `backend.sh kill9` then `backend.sh start` for the durability check; the report HTML is saved as `report.html` in the evidence dir.
Evidence: `$VERIFY_ROOT/evidence/<stamp>-backend-api/summary.json`.

## Gotchas

Providers are mock: the report is the fixed （Mock）示例公司全称 document and proves the pipeline, not model quality. `POST /jobs` answers `{jobId, deduplicated}` (201), the job object has `status` queued/running/done. Finance-lab task types need an authenticated owner context (403 `FINANCE_CONTEXT_REQUIRED`) and are not driven.
