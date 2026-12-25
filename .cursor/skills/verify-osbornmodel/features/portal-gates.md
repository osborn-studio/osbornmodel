# portal-gates

Portal CI gates (`ci.yml`).

## Sub-features

- `npm run lint`
- `npm run build` (result of setup.sh)
- `npm test` (vitest, ~2590 tests / 234 files)
- earnings-quality Chromium component check
- secret / PII scan
- manifest digest test

## How to get to it (user POV)

Developer / CI job `ci.yml`.

## Driving it with drive.py

```bash
.cursor/skills/verify-osbornmodel/scripts/session.sh portal-gates
```

`drive.py portal-gates` runs each as its own command; the build result is read from `$VERIFY_ROOT/logs/portal-build.rc` because `next/font/google` needs the network.
Evidence: `$VERIFY_ROOT/evidence/<stamp>-portal-gates/summary.json`.

## Gotchas

`npm audit` and the production smoke are BLOCKED (registry / production URL).
