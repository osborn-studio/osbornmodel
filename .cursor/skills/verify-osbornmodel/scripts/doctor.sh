#!/usr/bin/env bash
# Read-only: is this instance worth driving? Exit 0 = healthy.
source "$(dirname "$0")/env.sh"
bad=0
chk() { if eval "$2"; then printf 'ok       %s\n' "$1"; else printf 'FAIL     %s\n' "$1"; bad=1; fi; }
chk "non-root (uid $(id -u))" '[[ "$(id -u)" != 0 ]]'
chk "node is v$NODE_VERSION (exact pin)" '[[ "$(node --version)" == "v$NODE_VERSION" ]]'
chk "backend /health answers" 'curl -fsS -m 3 "$BACKEND_URL/health" | grep -q "\"ok\":true"'
chk "backend runs mock providers (the startup line says primary=mock)" 'grep -q "primary=mock" "$LOG_DIR/backend.log"'
chk "backend refuses a request without bearer (401)" '[[ "$(curl -s -m 3 -o /dev/null -w %{http_code} "$BACKEND_URL/jobs")" == 401 ]]'
chk "portal /login answers on $PORTAL_URL" 'curl -fsS -m 5 "$PORTAL_URL/login" >/dev/null'
chk "no real Supabase / provider variables in this environment" '! env | grep -qE "^(SUPABASE|NEXT_PUBLIC_SUPABASE|ANTHROPIC|OPENAI|PRIMARY_API|VERIFIER_API|SEARCH_API|BRAVE|TAVILY|E2E_)[A-Z_]*="'
exit $bad
