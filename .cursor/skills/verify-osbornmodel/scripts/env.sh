# Sourced by the verify-osbornmodel helpers. Paths, ports and SYNTHETIC values only. No real secret here.
SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "$SKILL_DIR/../../.." && pwd)"
CACHE_DIR="${VERIFY_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/verify-osbornmodel}"
VERIFY_ROOT="${VERIFY_ROOT:-${TMPDIR:-/tmp}/verify-osbornmodel}"
NODE_VERSION=22.23.1                               # engines + runtime.json + CI pin (exact patch)
NODE_DIR="$CACHE_DIR/nodepkg/node_modules/.bin"
BACKEND_PORT="${VERIFY_BACKEND_PORT:-18990}"       # research-backend (production default is 8990)
PORTAL_PORT="${VERIFY_PORTAL_PORT:-3101}"          # portal-v2 (the repo's own e2e uses 3100)
BACKEND_URL="http://127.0.0.1:$BACKEND_PORT"
PORTAL_URL="http://127.0.0.1:$PORTAL_PORT"
SYNTH_BACKEND_KEY="synthetic-backend-key-not-a-secret"   # invented per skill; the backend only runs on loopback
VERIFY_TOOLS_VENV="${VERIFY_TOOLS_VENV:-$CACHE_DIR/tools}"
PY="$VERIFY_TOOLS_VENV/bin/python"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
RUN_DIR="$VERIFY_ROOT/run"
LOG_DIR="$VERIFY_ROOT/logs"
EVIDENCE_ROOT="$VERIFY_ROOT/evidence"
export PATH="$NODE_DIR:$PATH"
# Synthetic Supabase: NEXT_PUBLIC_* are compile-time, so setup.sh builds the portal with exactly these.
# Port 9 is closed: nothing is ever fetched from a real project.
SYNTH_SUPABASE_URL="http://127.0.0.1:9"
SYNTH_SUPABASE_ANON="synthetic-anon-key-not-a-secret"
