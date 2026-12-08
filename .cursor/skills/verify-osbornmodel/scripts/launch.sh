#!/usr/bin/env bash
# Start the stack, idempotent: research-backend (mock providers, throwaway SQLite) on $BACKEND_PORT and the already built
# portal-v2 (`next start`) on $PORTAL_PORT. Ready = /ready 200 and the portal's /login answers.
set -euo pipefail
source "$(dirname "$0")/env.sh"
[[ "$(cat "$LOG_DIR/portal-build.rc" 2>/dev/null)" == 0 ]] || { echo "no successful portal build: run setup.sh" >&2; exit 1; }
mkdir -p "$RUN_DIR/home" "$EVIDENCE_ROOT"
if [[ -f "$RUN_DIR/portal.pid" ]] && kill -0 "$(cat "$RUN_DIR/portal.pid")" 2>/dev/null; then echo "already running"; exit 0; fi
port_taken() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
for p in "$BACKEND_PORT" "$PORTAL_PORT"; do port_taken "$p" && { echo "port $p is taken by something this skill did not start; refusing" >&2; exit 1; }; done
rm -rf "$RUN_DIR/backend-data"
"$(dirname "$0")/backend.sh" start
cd "$REPO_ROOT/portal-v2"
env -i PATH="$PATH" HOME="$RUN_DIR/home" NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production \
  NEXT_PUBLIC_SUPABASE_URL="$SYNTH_SUPABASE_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$SYNTH_SUPABASE_ANON" SUPABASE_URL="$SYNTH_SUPABASE_URL" SUPABASE_ANON_KEY="$SYNTH_SUPABASE_ANON" \
  BACKEND_API_KEY="$SYNTH_BACKEND_KEY" \
  setsid npx next start -H 127.0.0.1 -p "$PORTAL_PORT" >"$LOG_DIR/portal.log" 2>&1 &
echo $! >"$RUN_DIR/portal.pid"
for _ in $(seq 1 60); do
  curl -fsS -m 3 "$PORTAL_URL/login" >/dev/null 2>&1 && { echo "ready: backend $BACKEND_URL, portal $PORTAL_URL"; exit 0; }
  kill -0 "$(cat "$RUN_DIR/portal.pid")" 2>/dev/null || { echo "portal exited; see $LOG_DIR/portal.log" >&2; exit 1; }
  sleep 0.5
done
echo "portal not ready; see $LOG_DIR/portal.log" >&2; exit 1
