# portal-gate

The portal's access gate and login page, production build.

## Sub-features

- `/login`, `/register`, `/recover`, `/reset`, `/pending` public
- anonymous page requests redirect to `/login?from=<path>`
- anonymous `/api/*` -> 401 `{code:UNAUTHENTICATED}`
- failed login message
- the repo's Playwright specs' login handle

## How to get to it (user POV)

Open `http://127.0.0.1:3101/login`; sign-in posts to `/api/auth/login` (Supabase).

## Driving it with drive.py

```bash
.cursor/skills/verify-osbornmodel/scripts/session.sh portal-gate
```

`drive.py portal-gate`: urllib for status codes, Playwright chromium for the form (`get_by_placeholder('you@example.com')`, `get_by_placeholder('输入登录密码')`, button 进入工作台, `.login-error`). Screenshots `login.png`, `login-failed.png`.
Evidence: `$VERIFY_ROOT/evidence/<stamp>-portal-gate/summary.json`.

## Gotchas

FAIL recorded: `e2e/run-history.spec.ts`, `e2e/research-queue.spec.ts`, `e2e/dcf-fresh-data.spec.ts` fill `getByPlaceholder("••••••••")` for the password, but the login page's placeholder has been `输入登录密码` since commit ec6243f, so their `login()` helper times out even with credentials. Signed-in pages cannot be driven without a real Supabase project (BLOCKED).
