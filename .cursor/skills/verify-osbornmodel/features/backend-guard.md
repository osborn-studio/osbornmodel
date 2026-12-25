# backend-guard

Production fail-closed startup guards.

## Sub-features

- mock/omitted providers refused when `NODE_ENV=production` (exit 78 = EX_CONFIG)
- missing `BACKEND_API_KEY` refuses to start

## How to get to it (user POV)

Operators deploying the container (`NODE_ENV=production` is fixed in the Dockerfile).

## Driving it with drive.py

```bash
.cursor/skills/verify-osbornmodel/scripts/session.sh backend-guard
```

`drive.py backend-guard` starts `tsx src/index.ts` three times on port 18991 with a throwaway data dir and checks exit code and message.
Evidence: `$VERIFY_ROOT/evidence/<stamp>-backend-guard/summary.json`.

## Gotchas

The guard exists because a mock-backed production instance used to look healthy (`/ready` 200); do not weaken the check to accept exit 0.
