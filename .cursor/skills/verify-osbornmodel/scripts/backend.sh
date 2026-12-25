#!/usr/bin/env bash
# backend.sh start|stop|kill9 — the research-backend with MOCK providers, SQLite in $RUN_DIR/backend-data, bearer = synthetic key.
set -uo pipefail
source "$(dirname "$0")/env.sh"
pidf="$RUN_DIR/backend.pid"
case "${1:-}" in
  start)
    mkdir -p "$RUN_DIR/backend-data" "$LOG_DIR"
    cd "$REPO_ROOT/research-backend"
    env -i PATH="$PATH" HOME="$RUN_DIR/home" PORT="$BACKEND_PORT" BACKEND_API_KEY="$SYNTH_BACKEND_KEY" DATA_ROOT="$RUN_DIR/backend-data" \
      DATABASE_PATH="$RUN_DIR/backend-data/research.db" SEARCH_PROVIDER=mock JOB_LEASE_MS=5000 \
      setsid node_modules/.bin/tsx src/index.ts >>"$LOG_DIR/backend.log" 2>&1 &
    echo $! >"$pidf"
    for _ in $(seq 1 60); do curl -fsS -m 2 "$BACKEND_URL/ready" >/dev/null 2>&1 && exit 0; kill -0 "$(cat "$pidf")" 2>/dev/null || break; sleep 0.5; done
    echo "backend not ready; see $LOG_DIR/backend.log" >&2; exit 1 ;;
  stop) pid="$(cat "$pidf" 2>/dev/null || true)"; [[ -n "$pid" ]] && { kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null; for _ in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || exit 0; sleep 0.25; done; kill -KILL -- "-$pid" 2>/dev/null; }; exit 0 ;;
  kill9) pid="$(cat "$pidf")"; kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid"; exit 0 ;;
  *) echo "usage: $0 start|stop|kill9" >&2; exit 2 ;;
esac
