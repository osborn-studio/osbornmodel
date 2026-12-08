#!/usr/bin/env bash
# Stop only what launch.sh started, then delete $RUN_DIR. Evidence and logs stay.
set -uo pipefail
source "$(dirname "$0")/env.sh"
stop() { local pid="$1"; kill -0 "$pid" 2>/dev/null || return 0; kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
  for _ in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || return 0; sleep 0.25; done; kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null; }
[[ -f "$RUN_DIR/portal.pid" ]] && stop "$(cat "$RUN_DIR/portal.pid")"
[[ -f "$RUN_DIR/backend.pid" ]] && stop "$(cat "$RUN_DIR/backend.pid")"
rm -rf "$RUN_DIR"
echo "stopped; evidence kept in $EVIDENCE_ROOT"
ls -1 "$EVIDENCE_ROOT" 2>/dev/null | tail -10
