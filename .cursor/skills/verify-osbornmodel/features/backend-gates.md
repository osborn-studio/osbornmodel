# backend-gates

Research-backend CI gates.

## Sub-features

- `npm run build` (tsc --noEmit)
- `npm test` (vitest, ~690 tests / 74 files)

## How to get to it (user POV)

Developer / CI job `research-backend-ci.yml`.

## Driving it with drive.py

```bash
.cursor/skills/verify-osbornmodel/scripts/session.sh backend-gates
```

`drive.py backend-gates` runs both in `research-backend/` under the node 22.23.1 pin.
Evidence: `$VERIFY_ROOT/evidence/<stamp>-backend-gates/summary.json`.

## Gotchas

The docker image and container contract tests of that CI job are BLOCKED (no docker daemon).
